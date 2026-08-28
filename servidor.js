'use strict';

/* ===========================================================================
   LEILÃO DO FUTEBOL GR — SERVIDOR
   Salas de 2, 4 ou 8 técnicos. Vagas livres viram bots. Todas as regras
   vivem aqui; o navegador só manda intenções e desenha.
   =========================================================================== */

const express = require('express');
const http    = require('http');
const os      = require('os');
const path    = require('path');
const { Server } = require('socket.io');
const { ELENCO, LIGAS } = require('./elenco.js');

const PORTA = process.env.PORT || 3000;
const app = express();
const servidor = http.createServer(app);
const io = new Server(servidor, { cors: { origin: '*' } });
app.use(express.static(path.join(__dirname, 'public')));
app.get('/saude', (_, res) => res.send('ok'));

/* ===========================================================================
   POSIÇÕES E FORMAÇÕES
   =========================================================================== */
const POS = ["goleiro","zagueiro","lateral","volante","meia","ponta","centroavante"];
const ROT = {goleiro:"Goleiro", zagueiro:"Zagueiro", lateral:"Lateral", volante:"Volante",
             meia:"Meia", ponta:"Ponta", centroavante:"Centroavante"};
const TIERS = ["craque","mediano","bagre","lenda"];
const PESO_TIER = {craque:1.0, mediano:1.25, bagre:1.0, lenda:0.7};

const GRUPO = {goleiro:"goleiro", zagueiro:"defesa", lateral:"defesa",
               volante:"meio", meia:"meio", ponta:"ataque", centroavante:"ataque"};
const FOLGA_GRUPO = {goleiro:2, defesa:4, meio:4, ataque:4};

const FORMACOES = {
  5: {
    "1-1-1-1-1": {rot:"Clássica", desc:"Um de cada. O time mais equilibrado possível.",
                  slots:{goleiro:1, zagueiro:1, meia:1, ponta:1, centroavante:1}},
    "2-1-1":     {rot:"Retranca", desc:"Dois zagueiros e um volante. Sofre menos, cria menos.",
                  slots:{goleiro:1, zagueiro:2, volante:1, centroavante:1}},
    "1-1-2":     {rot:"Dois na área", desc:"Dois centroavantes. Aposta tudo no ataque.",
                  slots:{goleiro:1, zagueiro:1, meia:1, centroavante:2}}
  },
  7: {
    "2-3-1": {rot:"2-3-1", desc:"Meio-campo povoado, um homem na frente.",
              slots:{goleiro:1, zagueiro:2, volante:1, meia:1, ponta:1, centroavante:1}},
    "3-2-1": {rot:"3-2-1", desc:"Defesa de três com lateral. Sólida atrás.",
              slots:{goleiro:1, zagueiro:2, lateral:1, volante:1, meia:1, centroavante:1}},
    "2-2-2": {rot:"2-2-2", desc:"Dois atacantes. Troca segurança por gol.",
              slots:{goleiro:1, zagueiro:2, volante:1, meia:1, centroavante:2}}
  },
  11: {
    "4-4-2": {rot:"4-4-2", desc:"Duas linhas de quatro e dupla de ataque. O clássico.",
              slots:{goleiro:1, lateral:2, zagueiro:2, volante:2, meia:2, centroavante:2}},
    "4-3-3": {rot:"4-3-3", desc:"Dois pontas abertos. Ataque largo e móvel.",
              slots:{goleiro:1, lateral:2, zagueiro:2, volante:1, meia:2, ponta:2, centroavante:1}},
    "3-5-2": {rot:"3-5-2", desc:"Três zagueiros e alas subindo. Domina o meio.",
              slots:{goleiro:1, lateral:2, zagueiro:3, volante:2, meia:1, centroavante:2}}
  }
};

/* ===========================================================================
   PARÂMETROS
   =========================================================================== */
const PEN_GK    = {1:45, 2:55, 3:62, 4:68, 5:73, 6:78};
const PEN_LINHA = {1:10, 2:22, 3:34, 4:46, 5:56, 6:64};
const ORDEM_PEN = ["goleiro","zagueiro","lateral","volante","meia","ponta","centroavante"];

const PESO_ATQ = {centroavante:1.00, ponta:0.85, meia:0.62, volante:0.30, lateral:0.25, zagueiro:0.15, goleiro:0};
const PESO_DEF = {zagueiro:1.00, volante:0.70, lateral:0.65, meia:0.30, ponta:0.10, centroavante:0.05, goleiro:0};

const ESTILOS = {
  ofensivo:    {rot:"Ofensivo", desc:"Cria muito mais chances e concede espaço atrás. Atropela o equilibrado, mas se atira contra a retranca e leva contra-ataque.",
                atq:1.46, conc:1.34, def:0.92, k:1.25},
  equilibrado: {rot:"Equilibrado", desc:"Sem bônus e sem risco. Não se expõe, então sofre menos com quem se fecha — a paciência fura o bloqueio.",
                atq:1.06, conc:1.00, def:1.00, k:0.65},
  defensivo:   {rot:"Defensivo", desc:"Cria pouco e fecha os espaços. Antídoto do ofensivo, mas se desgasta contra quem tem paciência.",
                atq:0.74, conc:0.78, def:1.16, k:1.00}
};

const P = {base:5.0, amp:1.20, k:14, convA:0.23, convB:0.22, convK:15, defA:0.22, defB:0.38, defK:14};
const LENDA_MAX = 3, LENDA_CHANCES = 0.60, LENDA_CONV = 0.035, LENDA_PESO = 1.18, LENDA_PENAL = 8;

const NIVEIS_BOT = {
  /* A força não está em pagar mais — está em avaliar bem e não se empolgar.
     Quem paga demais fica sem caixa e entrega o resto do baralho ao adversário.
     Por isso o difícil é o MENOS agressivo dos três, e o mais preciso. */
  facil:       {rot:"Fácil", desc:"Avalia mal e se empolga nos lances. Gasta cedo e depois assiste ao resto do leilão sem caixa.",
                agressao:1.28, ruido:1.05, disciplina:0.30, pausa:[700,1700]},
  equilibrado: {rot:"Equilibrado", desc:"Joga como um humano razoável: erra às vezes, mas não faz besteira grande.",
                agressao:1.00, ruido:0.45, disciplina:0.75, pausa:[700,1900]},
  dificil:     {rot:"Difícil", desc:"Avalia com precisão, guarda caixa para as vagas que faltam e só briga pelas cartas que valem. Competitivo, não imbatível.",
                agressao:0.88, ruido:0.12, disciplina:1.00, pausa:[500,1400]}
};

const TEMPO_ORFA = 180000, TEMPO_FIM = 1800000, TICK_BOT = 450;
/* O preço percorre todo o intervalo em HOLANDES_PASSOS quedas. Com 10 quedas de
   600 ms, nenhuma carta prende a mesa por mais de 6 segundos — o que importa
   quando um leilão de 8 técnicos tem mais de cem cartas. */
const HOLANDES_TICK = 600, HOLANDES_PASSOS = 10;

const lg = (x,k) => 1/(1+Math.exp(-x/k));
const clamp = (v,a,b) => Math.min(b, Math.max(a, v));
const arred = x => Math.floor(x) + (Math.random() < (x - Math.floor(x)) ? 1 : 0);
const um = a => a[Math.floor(Math.random()*a.length)];
const entre = ([a,b]) => a + Math.random()*(b-a);

/* ===========================================================================
   ELENCO
   =========================================================================== */
function ligasDisponiveis(){
  const set = new Set();
  for(const p of POS) for(const t of TIERS) for(const j of (ELENCO[p]?.[t] || [])) set.add(j[2]);
  return [...set];
}
const LIGAS_ROT = Object.fromEntries(Object.entries(LIGAS || {}).map(([k,v]) => [k, v.rotulo || k]));
function poolDe(pos, tier, ligas){
  const l = ELENCO[pos]?.[tier] || [];
  if(!ligas || !ligas.length) return l;
  return l.filter(j => ligas.includes(j[2]));
}

/* ===========================================================================
   BARALHO
   =========================================================================== */
function necessariosPorPosicao(tecnicos){
  const nec = {}; for(const p of POS) nec[p] = 0;
  for(const t of tecnicos){
    /* usa os slots do próprio técnico: pode ser formação pronta ou montada por ele */
    const sl = t.slots || FORMACOES[t.tamanho][validaFormacao(t.tamanho, t.formacao)].slots;
    for(const [p, n] of Object.entries(sl)) nec[p] += n;
  }
  return nec;
}
function tamanhoBaralho(tecnicos){
  const nec = necessariosPorPosicao(tecnicos);
  const porGrupo = {};
  for(const p of POS) if(nec[p] > 0) porGrupo[GRUPO[p]] = (porGrupo[GRUPO[p]] || 0) + 1;
  const alvo = {};
  for(const p of POS){
    if(nec[p] === 0){ alvo[p] = 0; continue; }
    alvo[p] = nec[p] + Math.ceil(FOLGA_GRUPO[GRUPO[p]] / porGrupo[GRUPO[p]]);
  }
  return alvo;
}
function sorteiaTier(disponiveis){
  const alvo = (disponiveis && disponiveis.length) ? disponiveis : TIERS;
  const total = alvo.reduce((a,t) => a + PESO_TIER[t], 0);
  let r = Math.random()*total;
  for(const t of alvo){ if(r < PESO_TIER[t]) return t; r -= PESO_TIER[t]; }
  return alvo[alvo.length-1];
}
function montarBaralho(tecnicos, ligas){
  const alvo = tamanhoBaralho(tecnicos);
  const usados = new Set(), baralho = [];
  for(const pos of POS){
    for(let i = 0; i < alvo[pos]; i++){
      const vivos = TIERS.filter(t => poolDe(pos, t, ligas).some(j => !usados.has(j[0])));
      let c = null;
      for(let t = 0; t < 80 && !c; t++){
        const tier = sorteiaTier(vivos);
        const l = poolDe(pos, tier, ligas);
        if(!l.length) continue;
        const j = l[Math.floor(Math.random()*l.length)];
        if(!usados.has(j[0])) c = {n:j[0], ov:j[1], liga:j[2], clube:j[3] || null, tier, pos, lenda: tier === "lenda"};
      }
      if(!c) for(const tier of TIERS){
        const livre = poolDe(pos, tier, ligas).find(j => !usados.has(j[0]));
        if(livre){ c = {n:livre[0], ov:livre[1], liga:livre[2], clube:livre[3] || null, tier, pos, lenda: tier === "lenda"}; break; }
      }
      if(!c) continue;
      usados.add(c.n); baralho.push(c);
    }
  }
  for(let i = baralho.length-1; i > 0; i--){
    const j = Math.floor(Math.random()*(i+1));
    [baralho[i], baralho[j]] = [baralho[j], baralho[i]];
  }
  return baralho;
}

const validaFormacao = (tam, f) => (FORMACOES[tam] && FORMACOES[tam][f]) ? f : Object.keys(FORMACOES[tam])[0];
const distancia = (a,b) => Math.abs(ORDEM_PEN.indexOf(a) - ORDEM_PEN.indexOf(b));
function penalidade(de, para){
  if(de === para) return 0;
  const d = distancia(de, para);
  return (de === "goleiro" || para === "goleiro") ? PEN_GK[d] : PEN_LINHA[d];
}
function vagasLivres(tec){
  return POS.filter(p => (tec.slots[p] || 0) > (tec.time[p]?.length || 0));
}
function opcoes(tec, carta){
  return vagasLivres(tec)
    .map(p => ({pos:p, ov: Math.max(15, carta.ov - penalidade(carta.pos, p)), d: distancia(carta.pos, p)}))
    .sort((a,b) => b.ov - a.ov);
}
const totalSlots = tec => POS.reduce((a,p) => a + (tec.slots[p]||0), 0);
const escalados  = tec => POS.reduce((s,p) => s + (tec.time[p]?.length || 0), 0);
const completo   = tec => escalados(tec) >= totalSlots(tec);
const elencoDe   = tec => POS.flatMap(p => tec.time[p] || []);
function media(tec){
  const v = elencoDe(tec).map(j => j.overall);
  return v.length ? v.reduce((a,b)=>a+b,0)/v.length : 0;
}
const contaLendas = tec => elencoDe(tec).filter(j => j.lenda).length;

/* ===========================================================================
   QUÍMICA DE ELENCO
   Gente do mesmo campeonato e do mesmo clube se entende melhor. Vale de 0 a
   100 e rende no máximo +6% de chances e +5% na defesa do goleiro — pesa numa
   escolha apertada, longe de decidir a partida.
   =========================================================================== */
function quimicaDe(tec){
  const jogs = elencoDe(tec);
  if(jogs.length < 2) return {valor:0, ligas:[], clubes:[]};
  const porLiga = {}, porClube = {};
  for(const j of jogs){
    if(j.liga)  porLiga[j.liga]   = (porLiga[j.liga]   || 0) + 1;
    if(j.clube) porClube[j.clube] = (porClube[j.clube] || 0) + 1;
  }
  const n = jogs.length;
  const maiorLiga = Math.max(0, ...Object.values(porLiga));
  const paresClube = Object.values(porClube).reduce((s,k) => s + (k*(k-1))/2, 0);
  const parMax = (n*(n-1))/2;
  const blocoLiga  = (maiorLiga - 1) / Math.max(1, n - 1);
  const blocoClube = clamp(paresClube / Math.max(1, parMax*0.35), 0, 1);
  return {
    valor: Math.round(clamp(blocoLiga*62 + blocoClube*38, 0, 100)),
    ligas:  Object.entries(porLiga).filter(([,v]) => v >= 2).sort((a,b)=>b[1]-a[1]).slice(0,3),
    clubes: Object.entries(porClube).filter(([,v]) => v >= 2).sort((a,b)=>b[1]-a[1]).slice(0,3)
  };
}
const bonusQuiAtq = q => 1 + (q/100)*0.06;
const bonusQuiDef = q => 1 + (q/100)*0.05;

/* ===========================================================================
   MOTOR DA PARTIDA
   =========================================================================== */
/* Peso de referência: a média das formações prontas daquele tamanho. Serve de
   régua para medir se um time tem gente suficiente em cada setor. */
function refPesos(tam){
  const fs = Object.values(FORMACOES[tam]);
  let d = 0, a = 0;
  for(const f of fs) for(const [p,n] of Object.entries(f.slots)){ d += n*PESO_DEF[p]; a += n*PESO_ATQ[p]; }
  return {def: d/fs.length, atq: a/fs.length};
}
const REF = {5:refPesos(5), 7:refPesos(7), 11:refPesos(11)};

/* Força de um setor = qualidade média dos jogadores dele × cobertura.
   A cobertura compara quantos corpos você tem naquele setor com o normal.
   Sem zagueiro nenhum, a defesa despenca; empilhar zagueiros rende cada vez
   menos. É o que torna a formação livre uma decisão de verdade. */
function forca(tec, pesos, ref){
  let s = 0, w = 0;
  for(const p of POS) for(const j of (tec.time[p] || [])){ s += j.overall*pesos[p]; w += pesos[p]; }
  if(!w) return 38;
  const cobertura = clamp(Math.pow(w / Math.max(0.01, ref), 0.6), 0.55, 1.15);
  return (s/w) * cobertura;
}
const refDe = t => REF[t.tamanho] || REF[11];
const atq = t => forca(t, PESO_ATQ, refDe(t).atq);
const def = t => forca(t, PESO_DEF, refDe(t).def);
function cobertura(tec){
  const soma = (pesos) => POS.reduce((a,p) => a + (tec.slots[p]||0)*pesos[p], 0);
  const r = refDe(tec);
  return {
    def: clamp(Math.pow(soma(PESO_DEF)/Math.max(.01,r.def), 0.6), 0.55, 1.15),
    atq: clamp(Math.pow(soma(PESO_ATQ)/Math.max(.01,r.atq), 0.6), 0.55, 1.15)
  };
}

function qtdChances(a, d, meu, adv){
  const f = 0.58 + P.amp*lg(a-d, P.k);
  const b = P.base * f * ESTILOS[meu].atq * Math.pow(ESTILOS[adv].conc, ESTILOS[meu].k);
  return Math.max(1, Math.round(b + (Math.random()-0.5)*3));
}
function sorteiaAtacante(tec){
  const c = [];
  for(const p of POS){ if(p === "goleiro") continue;
    for(const j of (tec.time[p] || []))
      c.push({j, w: PESO_ATQ[p]*(0.5 + j.overall/110)*(j.lenda ? LENDA_PESO : 1)}); }
  const t = c.reduce((s,x)=>s+x.w, 0);
  if(!t) return null;
  let r = Math.random()*t;
  for(const x of c){ if(r < x.w) return x.j; r -= x.w; }
  return c[c.length-1].j;
}
const goleiroDe = tec => (tec.time.goleiro || [])[0] || null;
const conversao = (ov, lenda) => P.convA + P.convB*lg(ov-76, P.convK) + (lenda ? LENDA_CONV : 0);
const defender  = (gk, at, adv, qui) => clamp((P.defA + P.defB*lg(gk-at, P.defK)) * ESTILOS[adv].def * qui, 0.12, 0.72);

const PERDIDAS = [
  a => `${a} chuta cruzado e a bola sai raspando a trave`,
  a => `${a} pega mal na bola e manda por cima`,
  a => `${a} chuta forte e explode no travessão`,
  a => `${a} tenta a cobertura e erra o alvo`,
  a => `${a} finaliza torto de fora da área`,
  a => `${a} cai na área pedindo pênalti e o árbitro manda seguir`
];
function umLance(at, tecAdv, nA, nD, estAdv, quiAdv, min){
  const gk = goleiroDe(tecAdv), gkOv = gk ? gk.overall : 45;
  if(Math.random() >= conversao(at.overall, at.lenda))
    return {min, gol:false, tipo:"perdida", txt:`${um(PERDIDAS)(at.nome)} — ${nA}`};
  if(Math.random() < defender(gkOv, at.overall, estAdv, bonusQuiDef(quiAdv)))
    return {min, gol:false, tipo:"defesa",
      txt: gk ? `${gk.nome} espalma o chute de ${at.nome} — grande defesa de ${nD}`
              : `A zaga de ${nD} salva em cima da linha`};
  return {min, gol:true, tipo:"gol", txt:`GOL de ${at.nome}! ${nA} balança as redes`};
}
function periodo(A, B, qA, qB, de, ate, fator){
  const e1 = A.estilo || "equilibrado", e2 = B.estilo || "equilibrado";
  const ev = []; let g1 = 0, g2 = 0;
  const b1 = (qtdChances(atq(A), def(B), e1, e2) + LENDA_CHANCES*Math.min(LENDA_MAX, contaLendas(A))) * bonusQuiAtq(qA);
  const b2 = (qtdChances(atq(B), def(A), e2, e1) + LENDA_CHANCES*Math.min(LENDA_MAX, contaLendas(B))) * bonusQuiAtq(qB);
  const c1 = Math.max(0, arred(b1*fator)), c2 = Math.max(0, arred(b2*fator));
  const faixa = ate - de;
  for(let i=0;i<c1;i++){ const a = sorteiaAtacante(A); if(!a) break;
    const l = umLance(a, B, A.nome, B.nome, e2, qB, de + Math.floor(Math.random()*faixa) + 1);
    l.time = 1; if(l.gol) g1++; ev.push(l); }
  for(let i=0;i<c2;i++){ const a = sorteiaAtacante(B); if(!a) break;
    const l = umLance(a, A, B.nome, A.nome, e1, qA, de + Math.floor(Math.random()*faixa) + 1);
    l.time = 2; if(l.gol) g2++; ev.push(l); }
  return {ev: ev.sort((a,b)=>a.min-b.min), g1, g2};
}

const cobradores = tec => POS.filter(p => p !== "goleiro").flatMap(p => tec.time[p] || []).sort((a,b)=>b.overall-a.overall);
const GOL_PEN = [
  b => `${b} pega de bico no canto e mata o goleiro`,
  b => `${b} bate no ângulo. Golaço, não tinha defesa`,
  b => `${b} escolhe a cavadinha no meio do gol. Coragem`,
  b => `${b} manda rasteiro no canto direito, sem chance`,
  b => `${b} bate forte, a bola bate na trave e entra`,
  b => `${b} espera o goleiro cair e toca no outro canto`,
  b => `${b} bate meia altura, o goleiro encosta a ponta dos dedos e não segura`,
  b => `${b} bate com categoria no canto esquerdo`
];
const DEF_PEN = [
  (b,g) => `${b} bate no canto e ${g} voa para espalmar`,
  (b,g) => `${g} adivinha o lado e defende a cobrança de ${b}`,
  (b,g) => `${b} bate mal e ${g} pega com o pé`,
  (b,g) => `${g} fica firme no meio e ${b} bate em cima dele`,
  (b,g) => `${b} tenta o canto alto e ${g} defende com a ponta dos dedos`,
  (b,g) => `${g} defende, no rebote a bola sai. ${b} leva as mãos à cabeça`
];
const TRAVE_PEN = [b => `${b} bate na trave. A bola volta para o campo`,
  b => `${b} manda no travessão. O estádio inteiro suspira`,
  b => `${b} bate no pé da trave e a bola sai`];
const FORA_PEN = [b => `${b} manda por cima do travessão`,
  b => `${b} pega mal na bola e joga longe do gol`,
  b => `${b} escorrega na hora da batida e manda para fora`];

function penaltis(A, B){
  const c1 = cobradores(A), c2 = cobradores(B);
  const gk1 = goleiroDe(A), gk2 = goleiroDe(B), ev = [];
  let p1 = 0, p2 = 0;
  if(!c1.length || !c2.length) return {ev, p1: c1.length?1:0, p2: c2.length?1:0};
  const bate = (b, gk, nome, time, rodada) => {
    const gkOv = gk ? gk.overall : 45, gkNome = gk ? gk.nome : "o goleiro";
    const p = clamp(0.60 + 0.26*lg(b.overall + (b.lenda ? LENDA_PENAL : 0) - gkOv, 14), 0.48, 0.92);
    let resultado, txt;
    if(Math.random() < p){ resultado = "gol"; txt = um(GOL_PEN)(b.nome); if(time === 1) p1++; else p2++; }
    else {
      const r = Math.random();
      if(r < 0.60){ resultado = "defesa"; txt = um(DEF_PEN)(b.nome, gkNome); }
      else if(r < 0.75){ resultado = "trave"; txt = um(TRAVE_PEN)(b.nome); }
      else { resultado = "fora"; txt = um(FORA_PEN)(b.nome); }
    }
    ev.push({tipo:"pen", time, rodada, cobrador:b.nome, resultado, txt, p1, p2, nomeTime:nome});
  };
  for(let r = 0; r < 5; r++){
    bate(c1[r % c1.length], gk2, A.nome, 1, r+1);
    if(p1 - p2 > 5-r || p2 - p1 > 4-r) break;
    bate(c2[r % c2.length], gk1, B.nome, 2, r+1);
    if(Math.abs(p1-p2) > 4-r) break;
  }
  let i = 0;
  while(p1 === p2 && i < 40){
    bate(c1[(5+i) % c1.length], gk2, A.nome, 1, 6+i);
    bate(c2[(5+i) % c2.length], gk1, B.nome, 2, 6+i);
    i++;
  }
  if(p1 === p2){ if(Math.random() < 0.5) p1++; else p2++; }
  return {ev, p1, p2};
}

const snapshotTime = tec => ({nome:tec.nome, bot:!!tec.bot, time: JSON.parse(JSON.stringify(tec.time)),
  formacao:tec.formacao, slots:tec.slots, cobertura:cobertura(tec), tamanho:tec.tamanho, media:Math.round(media(tec)),
  lendas:contaLendas(tec), saldo:tec.saldo, gasto:tec.gasto, estilo:tec.estilo,
  quimica:quimicaDe(tec)});

function simularPartida(A, B, usaQuimica){
  const faltaA = totalSlots(A) - escalados(A), faltaB = totalSlots(B) - escalados(B);
  if(faltaA > 0 || faltaB > 0){
    const venc = (faltaA === faltaB) ? (media(A) >= media(B) ? 1 : 2) : (faltaA < faltaB ? 1 : 2);
    return {wo:true, venc, g1:0, g2:0, linha:[], penLinha:null, pen:null, ate:90, decidido:"W.O.",
      motivo: faltaA === faltaB
        ? "Os dois terminaram incompletos. Decidido pelo elenco de maior overall médio."
        : `${(faltaA > faltaB ? A : B).nome} não completou o time — faltaram ${Math.max(faltaA,faltaB)} posições.`,
      estilos:{1:A.estilo, 2:B.estilo}, times:{1:snapshotTime(A), 2:snapshotTime(B)}};
  }
  const qA = usaQuimica ? quimicaDe(A).valor : 0;
  const qB = usaQuimica ? quimicaDe(B).valor : 0;
  const pt = periodo(A,B,qA,qB,0,45,0.5), st = periodo(A,B,qA,qB,45,90,0.5);
  let g1 = pt.g1 + st.g1, g2 = pt.g2 + st.g2;
  const linha = [{min:0, tipo:"marco", txt:"Começa a partida"}, ...pt.ev,
    {min:45, tipo:"marco", txt:`Intervalo — ${A.nome} ${pt.g1} x ${pt.g2} ${B.nome}`}, ...st.ev,
    {min:90, tipo:"marco", txt:`Fim do tempo normal — ${g1} x ${g2}`}];
  let decidido = "tempo normal", pen = null, ate = 90;
  if(g1 === g2){
    const pr = periodo(A,B,qA,qB,90,120,0.34);
    g1 += pr.g1; g2 += pr.g2; ate = 120;
    linha.push({min:90, tipo:"marco", txt:"Empate. Vamos à prorrogação"}, ...pr.ev,
               {min:120, tipo:"marco", txt:`Fim da prorrogação — ${g1} x ${g2}`});
    decidido = "prorrogação";
    if(g1 === g2){ pen = penaltis(A,B); decidido = "pênaltis"; }
  }
  const venc = pen ? (pen.p1 > pen.p2 ? 1 : 2) : (g1 > g2 ? 1 : 2);
  return {wo:false, venc, g1, g2, linha, ate, decidido,
    penLinha: pen ? pen.ev : null, pen: pen ? {p1:pen.p1, p2:pen.p2} : null,
    estilos:{1:A.estilo, 2:B.estilo}, times:{1:snapshotTime(A), 2:snapshotTime(B)}};
}

/* ===========================================================================
   BOTS
   =========================================================================== */
const NOMES_BOT = ["Zagallo","Telê","Parreira","Luxemburgo","Felipão","Tite","Abel","Dorival",
                   "Renato","Cuca","Mano","Diniz","Jorge Jesus","Muricy","Vanderlei","Autuori"];
function nomeBot(usados){
  const livres = NOMES_BOT.filter(n => !usados.includes(n));
  return (livres.length ? um(livres) : "Técnico " + Math.floor(Math.random()*99));
}

function valorBot(sala, slot, carta){
  if(!carta) return 0;
  const t = sala.t[slot], niv = NIVEIS_BOT[sala.bot];
  const ops = opcoes(t, carta);
  if(!ops.length) return 0;
  const vagas = totalSlots(t) - escalados(t);
  if(vagas <= 0) return 0;
  const restam = Math.max(0, sala.baralho.length - sala.idx - 1);
  const porVaga = t.saldo / vagas;
  const qualidade = clamp((ops[0].ov - 55) / 40, 0.05, 1.45);
  const escassez = clamp(1 + (vagas - restam*0.4) * 0.18, 0.55, 2.1);
  const reserva = vagas > 1 ? 1 - 0.10*niv.disciplina : 1;
  let v = porVaga * qualidade * escassez * niv.agressao * reserva;
  if(carta.lenda) v *= 1 + 0.22*niv.disciplina;
  v *= 1 + (Math.random() - 0.5) * niv.ruido;
  return Math.max(0, Math.min(t.saldo, Math.floor(v)));
}
function agendarBot(sala, slot){
  sala.t[slot].quando = Date.now() + entre(NIVEIS_BOT[sala.bot].pausa);
}

function tickBots(sala){
  if(!sala || sala.status === "fim" || sala.status === "esperando") return;
  const agora = Date.now();

  if(sala.status === "tatica"){
    let mudou = false;
    for(const s of slots(sala)){
      const t = sala.t[s];
      if(!t || !t.bot || t.estilo || agora < (t.quando || 0)) continue;
      t.estilo = um(["ofensivo","equilibrado","defensivo"]);
      mudou = true;
    }
    if(mudou){ if(todosEstilos(sala)) return rodarTorneio(sala); transmitir(sala); }
    return;
  }
  if(sala.status !== "leilao") return;

  if(sala.fase === "escalar" && sala.pend){
    const t = sala.t[sala.pend.slot];
    if(t.bot && agora >= (t.quando || 0)){
      const niv = NIVEIS_BOT[sala.bot], ops = sala.pend.ops;
      const alvo = (niv.disciplina >= 0.9 || ops.length === 1) ? ops[0] : um(ops.slice(0, Math.min(2, ops.length)));
      finalizar(sala, alvo);
      transmitir(sala);
    }
    return;
  }

  if(sala.modoLeilao === "holandes"){
    for(const s of slots(sala)){
      const t = sala.t[s];
      if(!t.bot || t.passou || completo(t) || agora < (t.quando || 0)) continue;
      if(sala.preco <= valorBot(sala, s, sala.baralho[sala.idx]) && sala.preco <= t.saldo){
        comprarHolandes(sala, s); transmitir(sala); return;
      }
      agendarBot(sala, s);
    }
    return;
  }

  for(const s of slots(sala)){
    const t = sala.t[s];
    if(!t.bot || t.passou || completo(t) || sala.lanceDe === s || agora < (t.quando || 0)) continue;
    const teto = valorBot(sala, s, sala.baralho[sala.idx]);
    const proximo = sala.lance + 1 + Math.floor(Math.random()*3);
    if(teto >= proximo && proximo <= t.saldo) darLance(sala, s, proximo);
    else passar(sala, s);
    agendarBot(sala, s);
    transmitir(sala);
    return;                       // um bot por tick, para parecer gente
  }
}

/* ===========================================================================
   SALAS
   =========================================================================== */
const salas = new Map();
const slots = sala => Array.from({length: sala.nT}, (_,i) => i+1);

function gerarCodigo(){
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c; do { c = ""; for(let i=0;i<6;i++) c += a[Math.floor(Math.random()*a.length)]; } while(salas.has(c));
  return c;
}
const gerarToken = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
function tecnico(nome, orc, tamanho, formacao, bot, slots){
  const m = slots ? {formacao, slots} : montaSlots(tamanho, formacao, null);
  return {nome, saldo:orc, gasto:0, time:{}, passou:false, estilo:null, online:true,
          tamanho, formacao:m.formacao, slots:m.slots, bot:!!bot, quando:0};
}

function criarSala(cfg){
  const codigo = gerarCodigo();
  const sala = {
    codigo, orc:cfg.orc, tamanho:cfg.tamanho, ligas:cfg.ligas, serie:cfg.serie,
    velocidade:cfg.velocidade, nT:cfg.nT, bot:cfg.bot,
    modoLeilao:cfg.modoLeilao, quimica:cfg.quimica,
    status:"esperando", fase:"lance", baralho:[], idx:0,
    t:{}, sockets:{}, tokens:{},
    lance:0, lanceDe:null, pend:null, log:[], res:null,
    preco:0, precoTeto:0, timerPreco:null,
    modoRapido:cfg.modoRapido, rodadaVista:0, vistaTorneio:"partida",
    jogo:1, vitorias:{}, revanche:{}, loop:null, timerLimpeza:null
  };
  for(let s = 1; s <= cfg.nT; s++){
    sala.t[s] = null; sala.sockets[s] = null; sala.tokens[s] = null;
    sala.vitorias[s] = 0; sala.revanche[s] = false;
  }
  const m1 = montaSlots(cfg.tamanho, cfg.formacao, cfg.formacaoLivre);
  sala.t[1] = tecnico(cfg.nome, cfg.orc, cfg.tamanho, m1.formacao, false, m1.slots);
  salas.set(codigo, sala);
  sala.loop = setInterval(() => { try{ tickBots(sala); }catch(e){} }, TICK_BOT);
  return sala;
}
function apagarSala(s){
  if(s.timerLimpeza) clearTimeout(s.timerLimpeza);
  if(s.timerPreco) clearInterval(s.timerPreco);
  if(s.loop) clearInterval(s.loop);
  salas.delete(s.codigo);
}
function agendarLimpeza(s, ms){ if(s.timerLimpeza) clearTimeout(s.timerLimpeza); s.timerLimpeza = setTimeout(()=>apagarSala(s), ms); }
function cancelarLimpeza(s){ if(s.timerLimpeza){ clearTimeout(s.timerLimpeza); s.timerLimpeza = null; } }

function completarComBots(sala){
  const usados = slots(sala).filter(s => sala.t[s]).map(s => sala.t[s].nome);
  const fs = Object.keys(FORMACOES[sala.tamanho]);
  for(const s of slots(sala)){
    if(sala.t[s]) continue;
    const n = nomeBot(usados); usados.push(n);
    sala.t[s] = tecnico(n, sala.orc, sala.tamanho, um(fs), true);
  }
}

const publicoTec = t => t && ({
  nome:t.nome, bot:!!t.bot, saldo:t.saldo, gasto:t.gasto, time:t.time,
  passou:t.passou, online:t.online, tamanho:t.tamanho, formacao:t.formacao,
  slots:t.slots, cobertura:cobertura(t), estiloEscolhido:!!t.estilo,
  media:Math.round(media(t)), lendas:contaLendas(t), quimica:quimicaDe(t).valor,
  escalados:escalados(t), total:totalSlots(t)
});

function estadoPublico(sala){
  const c = sala.baralho[sala.idx] || null;
  const tec = {};
  for(const s of slots(sala)) tec[s] = publicoTec(sala.t[s]);
  return {
    codigo:sala.codigo, orc:sala.orc, tamanho:sala.tamanho, nT:sala.nT, bot:sala.bot,
    ligas:sala.ligas, velocidade:sala.velocidade, modoLeilao:sala.modoLeilao, quimica:sala.quimica,
    status:sala.status, fase:sala.fase, carta:c, idx:sala.idx, total:sala.baralho.length,
    restamMesmaPos: c ? sala.baralho.slice(sala.idx+1).filter(x => x.pos === c.pos).length : 0,
    lance:sala.lance, lanceDe:sala.lanceDe, preco:sala.preco, precoTeto:sala.precoTeto,
    modoRapido:sala.modoRapido, rodadaVista:sala.rodadaVista, vistaTorneio:sala.vistaTorneio,
    pend: sala.pend ? {slot:sala.pend.slot, carta:sala.pend.carta, ops:sala.pend.ops} : null,
    log:sala.log.slice(0,60), res:sala.res,
    ocupadas: slots(sala).filter(s => sala.t[s]).length,
    serie:{atual:sala.jogo, total:sala.serie, vitorias:{...sala.vitorias},
           precisa: sala.serie > 1 ? Math.ceil((sala.serie+1)/2) : null, revanche:{...sala.revanche}},
    t:tec
  };
}
const transmitir = sala => io.to(sala.codigo).emit('estado', estadoPublico(sala));

/* ===========================================================================
   LEILÃO
   =========================================================================== */
function iniciarLeilao(sala){
  sala.baralho = montarBaralho(slots(sala).map(s => sala.t[s]), sala.ligas);
  sala.idx = 0; sala.log = []; sala.res = null;
  for(const s of slots(sala)){
    const t = sala.t[s];
    t.time = {}; t.saldo = sala.orc; t.gasto = 0; t.estilo = null; t.passou = false;
    sala.revanche[s] = false;
  }
  sala.status = "leilao";
  prepararCarta(sala);
}
function prepararCarta(sala){
  sala.lance = 0; sala.lanceDe = null; sala.fase = "lance"; sala.pend = null;
  for(const s of slots(sala)){
    sala.t[s].passou = completo(sala.t[s]);
    if(sala.t[s].bot) agendarBot(sala, s);
  }
  if(sala.modoLeilao === "holandes") iniciarHolandes(sala);
}

function darLance(sala, slot, valor){
  if(sala.status !== "leilao" || sala.fase !== "lance") return "O leilão não está aberto.";
  if(sala.modoLeilao === "holandes") return "Neste modo o preço cai sozinho — use Comprar.";
  const t = sala.t[slot], v = Math.floor(Number(valor));
  if(!Number.isFinite(v) || v < 1) return "Valor inválido.";
  if(completo(t))     return "Seu time já está completo.";
  if(t.passou)        return "Você passou nesta carta. Passar é definitivo.";
  if(v <= sala.lance) return `Precisa superar ${sala.lance}.`;
  if(v > t.saldo)     return `Seu caixa tem ${t.saldo} mi.`;
  sala.lance = v; sala.lanceDe = slot;
  conferir(sala);
  return null;
}
function passar(sala, slot){
  if(sala.status !== "leilao" || sala.fase !== "lance") return "O leilão não está aberto.";
  if(sala.modoLeilao !== "holandes" && sala.lanceDe === slot) return "Você está na frente. Não dá para passar agora.";
  sala.t[slot].passou = true;
  conferir(sala);
  return null;
}
function conferir(sala){
  const ativos = slots(sala).filter(s => !sala.t[s].passou);
  if(sala.lanceDe){ if(ativos.length <= 1) arrematar(sala, sala.lanceDe, sala.lance); }
  else if(ativos.length === 0) arrematar(sala, null, 0);
}

/* O teto acompanha o dinheiro que ainda existe na mesa, não o orçamento
   inicial. Sem isso, com os times meio montados o preço começaria muito acima
   do que qualquer um pode pagar e a descida viraria espera pura. */
function tetoHolandes(sala, carta){
  const vagas = slots(sala).reduce((a,s) => a + (totalSlots(sala.t[s]) - escalados(sala.t[s])), 0);
  const caixa = slots(sala).reduce((a,s) => a + sala.t[s].saldo, 0);
  const maiorCaixa = Math.max(...slots(sala).map(s => sala.t[s].saldo));
  const porVaga = caixa / Math.max(1, vagas);
  const q = clamp((carta.ov - 50) / 45, 0.12, 1.5);
  return clamp(Math.round(porVaga * q * 1.6), 3, Math.max(3, maiorCaixa));
}
function iniciarHolandes(sala){
  if(sala.timerPreco){ clearInterval(sala.timerPreco); sala.timerPreco = null; }
  const c = sala.baralho[sala.idx];
  if(!c) return;
  sala.precoTeto = tetoHolandes(sala, c);
  sala.preco = sala.precoTeto;
  const passo = Math.max(1, Math.ceil(sala.precoTeto / HOLANDES_PASSOS));
  sala.timerPreco = setInterval(() => {
    if(sala.status !== "leilao" || sala.fase !== "lance"){ clearInterval(sala.timerPreco); sala.timerPreco = null; return; }
    sala.preco -= passo;
    if(sala.preco <= 1){
      sala.preco = 1;
      clearInterval(sala.timerPreco); sala.timerPreco = null;
      setTimeout(() => {
        if(sala.status === "leilao" && sala.fase === "lance"){ arrematar(sala, null, 0); transmitir(sala); }
      }, 900);
    }
    transmitir(sala);
  }, HOLANDES_TICK);
}
function comprarHolandes(sala, slot){
  if(sala.status !== "leilao" || sala.fase !== "lance") return "O leilão não está aberto.";
  if(sala.modoLeilao !== "holandes") return "Este leilão é de lance crescente.";
  const t = sala.t[slot];
  if(completo(t)) return "Seu time já está completo.";
  if(t.passou)    return "Você desistiu desta carta.";
  if(sala.preco > t.saldo) return `Seu caixa tem ${t.saldo} mi.`;
  if(sala.timerPreco){ clearInterval(sala.timerPreco); sala.timerPreco = null; }
  arrematar(sala, slot, sala.preco);
  return null;
}

const nomeCarta = c => c.clube ? `${c.n} (${c.clube})` : c.n;

function arrematar(sala, slot, preco){
  const c = sala.baralho[sala.idx];
  if(!c) return;
  if(!slot){
    sala.log.unshift({txt:`${nomeCarta(c)} — ${ROT[c.pos]} — sem interessados, saiu do mercado`, tier:"nada"});
    avancar(sala); return;
  }
  const tec = sala.t[slot];
  tec.saldo -= preco; tec.gasto += preco;
  sala.log.unshift({txt:`${nomeCarta(c)} (${c.ov} OVR) para ${tec.nome} a ${preco} mi`, tier:c.tier});
  const ops = opcoes(tec, c);
  if(!ops.length){ avancar(sala); return; }
  sala.pend = {slot, carta:c, ops};
  if(ops.length === 1){ finalizar(sala, ops[0]); return; }
  sala.fase = "escalar";
  if(tec.bot) agendarBot(sala, slot);
  transmitir(sala);
}
function finalizar(sala, op){
  const c = sala.pend.carta, tec = sala.t[sala.pend.slot];
  (tec.time[op.pos] = tec.time[op.pos] || []).push({
    nome:c.n, clube:c.clube, liga:c.liga, tier:c.tier, lenda:!!c.lenda,
    overall:op.ov, ovOrig:c.ov, posOrig:c.pos, fora: op.d > 0});
  sala.log.unshift({txt: op.d > 0
    ? `${c.n} escalado como ${ROT[op.pos]} — fora de posição, ${c.ov} vira ${op.ov} OVR`
    : `${c.n} escalado como ${ROT[op.pos]} — posição natural`, tier:c.tier});
  sala.fase = "lance"; sala.pend = null;
  avancar(sala);
}
/* Modo rápido: quando TODOS já preencheram uma posição, as cartas restantes
   dela saem do baralho. Só poda se ainda sobrar carta suficiente para as vagas
   que faltam, senão o atalho viraria derrota por W.O. */
function podarBaralho(sala){
  if(!sala.modoRapido) return;
  const saturadas = POS.filter(p =>
    slots(sala).every(x => (sala.t[x].slots[p]||0) <= (sala.t[x].time[p]?.length||0)));
  if(!saturadas.length) return;
  const restantes = sala.baralho.slice(sala.idx);
  const cortadas = restantes.filter(c => saturadas.includes(c.pos));
  if(!cortadas.length) return;
  const vagas = slots(sala).reduce((a,x) => a + (totalSlots(sala.t[x]) - escalados(sala.t[x])), 0);
  if(restantes.length - cortadas.length < vagas + 2) return;
  sala.baralho = sala.baralho.slice(0, sala.idx)
    .concat(restantes.filter(c => !saturadas.includes(c.pos)));
  sala.log.unshift({tier:"nada", txt:
    `${cortadas.length} carta${cortadas.length>1?"s":""} descartada${cortadas.length>1?"s":""} — todos já preencheram ${saturadas.map(p=>ROT[p].toLowerCase()).join(", ")}`});
}

function avancar(sala){
  if(sala.log.length > 80) sala.log.length = 80;
  sala.idx++;
  podarBaralho(sala);
  if(slots(sala).every(s => completo(sala.t[s])) || sala.idx >= sala.baralho.length){ encerrarLeilao(sala); return; }
  prepararCarta(sala);
  transmitir(sala);
}
function encerrarLeilao(sala){
  if(sala.timerPreco){ clearInterval(sala.timerPreco); sala.timerPreco = null; }
  sala.status = "tatica";
  for(const s of slots(sala)) if(sala.t[s].bot) agendarBot(sala, s);
  transmitir(sala);
}
const todosEstilos = sala => slots(sala).every(s => !!sala.t[s].estilo);

/* ===========================================================================
   CHAVEAMENTO
   =========================================================================== */
function rodarTorneio(sala){
  const ordem = slots(sala).slice();
  for(let i=ordem.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [ordem[i],ordem[j]]=[ordem[j],ordem[i]]; }
  const rodadas = [];
  let vivos = ordem;
  while(vivos.length > 1){
    const jogos = [];
    for(let i=0;i<vivos.length;i+=2){
      const a = vivos[i], b = vivos[i+1];
      const r = simularPartida(sala.t[a], sala.t[b], sala.quimica);
      jogos.push({a, b, venc: r.venc === 1 ? a : b, partida:r});
    }
    rodadas.push(jogos);
    vivos = jogos.map(j => j.venc);
  }
  const campeao = vivos[0];
  sala.vitorias[campeao]++;
  const precisa = sala.serie > 1 ? Math.ceil((sala.serie+1)/2) : null;
  const nomes = sala.nT === 8 ? ["Quartas de final","Semifinal","Final"]
              : sala.nT === 4 ? ["Semifinal","Final"] : ["Partida"];
  sala.rodadaVista = 0; sala.vistaTorneio = "partida";
  sala.res = {
    torneio: sala.nT > 2, nT: sala.nT,
    rodadas: rodadas.map((jogos,i) => ({nome: nomes[i] || `Rodada ${i+1}`, jogos})),
    campeao,
    serie:{atual:sala.jogo, total:sala.serie, precisa, vitorias:{...sala.vitorias},
           campeao: precisa && sala.vitorias[campeao] >= precisa ? campeao : null}
  };
  sala.status = "partida";
  transmitir(sala);
  agendarLimpeza(sala, TEMPO_FIM);
}

/* ===========================================================================
   SOCKETS
   =========================================================================== */
function acheSala(socket){
  const s = salas.get(socket.data.codigo);
  if(!s || !socket.data.slot) return null;
  if(s.sockets[socket.data.slot] !== socket.id) return null;
  return s;
}
/* Aceita uma formação pronta ou uma montada pelo jogador. A única exigência é
   um goleiro e o total exato de vagas — o resto é escolha dele, com as
   consequências que a cobertura de setor impõe. */
function montaSlots(tam, formacao, livre){
  if(formacao === 'livre' && livre && typeof livre === 'object'){
    const sl = {}; let tot = 0;
    for(const p of POS){
      const n = Math.max(0, Math.min(tam, parseInt(livre[p], 10) || 0));
      if(n){ sl[p] = n; tot += n; }
    }
    sl.goleiro = 1;
    tot = POS.reduce((a,p) => a + (sl[p]||0), 0);
    if(tot === tam) return {formacao:'livre', slots:sl};
  }
  const f = validaFormacao(tam, formacao);
  return {formacao:f, slots: {...FORMACOES[tam][f].slots}};
}

io.on('connection', (socket) => {
  socket.emit('config', {
    formacoes:FORMACOES, estilos:ESTILOS, posicoes:POS, rotulos:ROT, niveis:NIVEIS_BOT,
    ligas: ligasDisponiveis().map(l => ({chave:l, rot: LIGAS_ROT[l] || l}))
  });

  socket.on('criarSala', (d, cb) => {
    try{
      const nome = String(d?.nome || '').trim().slice(0,24) || 'Técnico 1';
      const orc  = Math.max(20, Math.min(9999, parseInt(d?.orc, 10) || 100));
      const tamanho = [5,7,11].includes(Number(d?.tamanho)) ? Number(d.tamanho) : 5;
      const nT = [2,4,8].includes(Number(d?.nT)) ? Number(d.nT) : 2;
      const formacao = d?.formacao === 'livre' ? 'livre' : validaFormacao(tamanho, d?.formacao);
      const serie = (nT === 2 && [1,3,5,7].includes(Number(d?.serie))) ? Number(d.serie) : 1;
      const velocidade = ['lento','normal','rapido'].includes(d?.velocidade) ? d.velocidade : 'normal';
      const bot = NIVEIS_BOT[d?.bot] ? d.bot : 'equilibrado';
      const modoLeilao = ['ingles','holandes'].includes(d?.modoLeilao) ? d.modoLeilao : 'ingles';
      const quimica = !!d?.quimica;
      const modoRapido = !!d?.modoRapido;
      const todas = ligasDisponiveis();
      let ligas = Array.isArray(d?.ligas) ? d.ligas.filter(l => todas.includes(l)) : [];
      if(!ligas.length) ligas = todas;
      const sala = criarSala({nome, orc, tamanho, formacao, formacaoLivre:d?.livre, ligas, serie, velocidade, nT, bot, modoLeilao, quimica, modoRapido});
      sala.sockets[1] = socket.id; sala.tokens[1] = gerarToken();
      socket.data.codigo = sala.codigo; socket.data.slot = 1;
      socket.join(sala.codigo);
      cb?.({ok:true, codigo:sala.codigo, slot:1, token:sala.tokens[1]});
      transmitir(sala);
    }catch(e){ cb?.({ok:false, erro:'Não consegui abrir a sala.'}); }
  });

  socket.on('entrarSala', (d, cb) => {
    try{
      const codigo = String(d?.codigo || '').trim().toUpperCase();
      const nome = String(d?.nome || '').trim().slice(0,24) || 'Técnico';
      const sala = salas.get(codigo);
      if(!sala) return cb?.({ok:false, erro:'Sala não encontrada. Confira o código.'});
      if(sala.status !== 'esperando') return cb?.({ok:false, erro:'Essa partida já começou.'});
      const livre = slots(sala).find(s => !sala.t[s]);
      if(!livre) return cb?.({ok:false, erro:'Essa sala já está cheia.'});
      const mg = montaSlots(sala.tamanho, d?.formacao, d?.livre);
      sala.t[livre] = tecnico(nome, sala.orc, sala.tamanho, mg.formacao, false, mg.slots);
      sala.sockets[livre] = socket.id; sala.tokens[livre] = gerarToken();
      socket.data.codigo = codigo; socket.data.slot = livre;
      socket.join(codigo);
      cancelarLimpeza(sala);
      cb?.({ok:true, codigo, slot:livre, token:sala.tokens[livre]});
      if(slots(sala).every(s => sala.t[s])) iniciarLeilao(sala);   // sala cheia de gente: começa
      transmitir(sala);
    }catch(e){ cb?.({ok:false, erro:'Não consegui entrar.'}); }
  });

  /* O anfitrião fecha a sala antes de encher: as vagas restantes viram bots. */
  socket.on('comecar', () => {
    const sala = acheSala(socket);
    if(!sala || socket.data.slot !== 1 || sala.status !== 'esperando') return;
    completarComBots(sala);
    iniciarLeilao(sala);
    transmitir(sala);
  });

  socket.on('reconectar', (d, cb) => {
    const sala = salas.get(String(d?.codigo || '').toUpperCase());
    if(!sala) return cb?.({ok:false, erro:'Sala não existe mais.'});
    const slot = Number(d?.slot);
    if(!slots(sala).includes(slot)) return cb?.({ok:false, erro:'Cadeira inválida.'});
    if(!sala.tokens[slot] || sala.tokens[slot] !== d?.token) return cb?.({ok:false, erro:'Crachá não confere.'});
    cancelarLimpeza(sala);
    sala.sockets[slot] = socket.id;
    if(sala.t[slot]) sala.t[slot].online = true;
    socket.data.codigo = sala.codigo; socket.data.slot = slot;
    socket.join(sala.codigo);
    cb?.({ok:true, codigo:sala.codigo, slot});
    transmitir(sala);
  });

  socket.on('lance', d => {
    const s = acheSala(socket); if(!s) return;
    const e = darLance(s, socket.data.slot, d?.valor);
    if(e) socket.emit('recusado', {msg:e});
    transmitir(s);
  });
  socket.on('comprar', () => {
    const s = acheSala(socket); if(!s) return;
    const e = comprarHolandes(s, socket.data.slot);
    if(e) socket.emit('recusado', {msg:e});
    transmitir(s);
  });
  socket.on('passar', () => {
    const s = acheSala(socket); if(!s) return;
    const e = passar(s, socket.data.slot);
    if(e) socket.emit('recusado', {msg:e});
    transmitir(s);
  });
  socket.on('escalar', d => {
    const s = acheSala(socket); if(!s) return;
    if(s.status !== 'leilao' || s.fase !== 'escalar' || !s.pend) return;
    if(s.pend.slot !== socket.data.slot) return;
    const op = s.pend.ops.find(o => o.pos === d?.pos);
    if(!op) return;
    finalizar(s, op);
    transmitir(s);
  });
  socket.on('estilo', d => {
    const s = acheSala(socket); if(!s) return;
    if(s.status !== 'tatica' || !ESTILOS[d?.estilo]) return;
    s.t[socket.data.slot].estilo = d.estilo;
    if(todosEstilos(s)) rodarTorneio(s);
    else transmitir(s);
  });

  socket.on('revanche', (d) => {
    const s = acheSala(socket); if(!s) return;
    if(s.status !== 'partida' && s.status !== 'fim') return;
    const nova = !!d?.novaSerie;
    if(s.res?.serie?.campeao && !nova) return;
    s.revanche[socket.data.slot] = nova ? 'nova' : true;
    const humanos = slots(s).filter(x => s.t[x] && !s.t[x].bot && s.sockets[x]);
    if(humanos.length && humanos.every(x => s.revanche[x])){
      if(Object.values(s.revanche).includes('nova')){
        for(const x of slots(s)) s.vitorias[x] = 0;
        s.jogo = 1;
      } else s.jogo++;
      cancelarLimpeza(s);
      s.status = 'preparo';          // antes do próximo leilão dá para remexer no time
      s.prontos = {};
    }
    transmitir(s);
  });

  /* Entre um torneio e o próximo: cada um ajusta a formação, o anfitrião
     ajusta as ligas e o modo rápido, e ele dá a largada. */
  socket.on('formacao', (d) => {
    const s = acheSala(socket); if(!s) return;
    if(s.status !== 'preparo' && s.status !== 'esperando') return;
    const t = s.t[socket.data.slot]; if(!t) return;
    const m = montaSlots(s.tamanho, d?.formacao, d?.livre);
    t.formacao = m.formacao; t.slots = m.slots;
    transmitir(s);
  });
  socket.on('ajustarSala', (d) => {
    const s = acheSala(socket); if(!s) return;
    if(socket.data.slot !== 1) return;
    if(s.status !== 'preparo' && s.status !== 'esperando') return;
    const todas = ligasDisponiveis();
    const ligas = Array.isArray(d?.ligas) ? d.ligas.filter(l => todas.includes(l)) : [];
    if(ligas.length) s.ligas = ligas;
    if(typeof d?.modoRapido === 'boolean') s.modoRapido = d.modoRapido;
    if(['lento','normal','rapido'].includes(d?.velocidade)) s.velocidade = d.velocidade;
    transmitir(s);
  });
  socket.on('largar', () => {
    const s = acheSala(socket); if(!s) return;
    if(socket.data.slot !== 1 || s.status !== 'preparo') return;
    iniciarLeilao(s);
    transmitir(s);
  });

  /* Velocidade e avanço do chaveamento: só o anfitrião, para que todos vejam
     a mesma coisa ao mesmo tempo e ninguém adiante o resultado. */
  socket.on('velocidade', (d) => {
    const s = acheSala(socket); if(!s) return;
    if(socket.data.slot !== 1) return;
    if(!['lento','normal','rapido'].includes(d?.velocidade)) return;
    s.velocidade = d.velocidade;
    transmitir(s);
  });
  socket.on('torneioProximo', () => {
    const s = acheSala(socket); if(!s) return;
    if(socket.data.slot !== 1 || s.status !== 'partida' || !s.res) return;
    if(s.vistaTorneio === 'partida'){ s.vistaTorneio = 'chave'; }
    else if(s.rodadaVista < s.res.rodadas.length - 1){ s.rodadaVista++; s.vistaTorneio = 'partida'; }
    else { s.vistaTorneio = 'fim'; }
    transmitir(s);
  });

  socket.on('sair', () => {
    const s = salas.get(socket.data.codigo); if(!s) return;
    const slot = socket.data.slot;
    if(s.sockets[slot] !== socket.id) return;
    s.tokens[slot] = null; s.sockets[slot] = null;
    if(s.t[slot]) s.t[slot].online = false;
    socket.leave(s.codigo);
    socket.data.codigo = null; socket.data.slot = null;
    transmitir(s);
    if(slots(s).every(x => !s.sockets[x])) agendarLimpeza(s, 15000);
  });

  /* Almanaque: a base inteira, sob demanda, para o jogador folhear fora da
     partida. Vai uma vez só e o navegador filtra o resto localmente. */
  socket.on('almanaque', (d, cb) => {
    const out = [];
    for(const pos of POS) for(const tier of TIERS)
      for(const j of (ELENCO[pos]?.[tier] || []))
        out.push({n:j[0], ov:j[1], liga:j[2], clube:j[3] || null, pos, tier});
    cb?.({ok:true, jogadores:out,
          ligas: ligasDisponiveis().map(l => ({chave:l, rot: LIGAS_ROT[l] || l})),
          rotulos: ROT, posicoes: POS});
  });

  socket.on('espiar', (d, cb) => {
    const s = salas.get(String(d?.codigo || '').trim().toUpperCase());
    if(!s) return cb?.({ok:false, erro:'Sala não encontrada.'});
    cb?.({ok:true, tamanho:s.tamanho, orc:s.orc, serie:s.serie, ligas:s.ligas, nT:s.nT,
          modoLeilao:s.modoLeilao, quimica:s.quimica, velocidade:s.velocidade, bot:s.bot, modoRapido:s.modoRapido,
          cheia: s.status !== 'esperando' || !slots(s).some(x => !s.t[x]),
          anfitriao: s.t[1]?.nome || '', ocupadas: slots(s).filter(x => s.t[x]).length});
  });

  socket.on('disconnect', () => {
    const s = salas.get(socket.data.codigo); if(!s) return;
    const slot = socket.data.slot;
    if(s.sockets[slot] !== socket.id) return;
    s.sockets[slot] = null;
    if(s.t[slot]) s.t[slot].online = false;
    transmitir(s);
    if(slots(s).every(x => !s.sockets[x])) agendarLimpeza(s, TEMPO_ORFA);
  });
});

/* ===========================================================================
   SUBIR
   =========================================================================== */
function ipLocal(){
  for(const l of Object.values(os.networkInterfaces()))
    for(const i of l || []) if(i.family === 'IPv4' && !i.internal) return i.address;
  return 'localhost';
}
if(require.main === module){
  const n = POS.reduce((s,p) => s + TIERS.reduce((x,t) => x + (ELENCO[p]?.[t]?.length || 0), 0), 0);
  servidor.listen(PORTA, '0.0.0.0', () => {
    console.log('\n  LEILÃO DO FUTEBOL GR');
    console.log('  ---------------------------------------');
    console.log(`  Local   http://localhost:${PORTA}`);
    console.log(`  Rede    http://${ipLocal()}:${PORTA}`);
    console.log(`  ${n} jogadores · ${POS.length} posições · ${ligasDisponiveis().length} ligas`);
    console.log('  Salas de 2, 4 ou 8 técnicos, com bots nas vagas livres\n');
  });
}

module.exports = {montarBaralho, tamanhoBaralho, necessariosPorPosicao, criarSala, iniciarLeilao,
  completarComBots, darLance, passar, comprarHolandes, finalizar, opcoes, rodarTorneio,
  simularPartida, quimicaDe, valorBot, tickBots, salas, slots, POS, FORMACOES, ESTILOS,
  NIVEIS_BOT, completo, escalados, totalSlots, media, ligasDisponiveis, todosEstilos, prepararCarta,
  montaSlots, cobertura, podarBaralho, REF};
