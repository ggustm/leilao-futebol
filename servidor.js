'use strict';

/* ===========================================================================
   LEILÃO DO FUTEBOL GR — SERVIDOR
   Todas as regras vivem aqui. O navegador só manda intenções e desenha.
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
/* Peso de sorteio por categoria. Lendas são deliberadamente mais raras:
   já carregam overall alto e ainda ganham a vantagem de classe. */
const PESO_TIER = {craque:1.0, mediano:1.25, bagre:1.0, lenda:0.7};
const LENDA_MAX = 3;          // teto de lendas que rendem bônus, para não bolar de neve
const LENDA_CHANCES = 0.60;   // chances extras por lenda em campo
const LENDA_CONV = 0.035;     // acréscimo na conversão da finalização
const LENDA_PESO = 1.18;      // peso extra ao ser sorteada para finalizar
const LENDA_PENAL = 8;        // acréscimo no cálculo da cobrança de pênalti

// Grupos usados na fórmula de dimensionamento do baralho
const GRUPO = {goleiro:"goleiro", zagueiro:"defesa", lateral:"defesa",
               volante:"meio", meia:"meio", ponta:"ataque", centroavante:"ataque"};
const FOLGA_GRUPO = {goleiro:2, defesa:4, meio:4, ataque:4};

const FORMACOES = {
  5: {
    "1-1-1-1-1": {rot:"Clássica",  desc:"Um de cada. O time mais equilibrado possível.",
                  slots:{goleiro:1, zagueiro:1, meia:1, ponta:1, centroavante:1}},
    "2-1-1":     {rot:"Retranca",  desc:"Dois zagueiros e um volante. Sofre menos, cria menos.",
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
   PARÂMETROS DE JOGO
   =========================================================================== */
const PEN_GK    = {1:45, 2:55, 3:62, 4:68, 5:73, 6:78};
const PEN_LINHA = {1:10, 2:22, 3:34, 4:46, 5:56, 6:64};
const ORDEM_PEN = ["goleiro","zagueiro","lateral","volante","meia","ponta","centroavante"];

const PESO_ATQ = {centroavante:1.00, ponta:0.85, meia:0.62, volante:0.30, lateral:0.25, zagueiro:0.15, goleiro:0};
const PESO_DEF = {zagueiro:1.00, volante:0.70, lateral:0.65, meia:0.30, ponta:0.10, centroavante:0.05, goleiro:0};

/* Três alavancas por estilo, para que nenhum domine os outros dois:
   atq  — quanto o próprio time cria
   conc — quanto o time deixa o adversário criar (espaço concedido)
   def  — quanto o próprio goleiro rende
   O desenho é pedra-papel-tesoura: o ofensivo atropela o equilibrado, o
   equilibrado tem paciência contra o defensivo, e o defensivo pega o
   ofensivo no contra-ataque. */
const ESTILOS = {
  ofensivo:    {rot:"Ofensivo",    desc:"Cria muito mais chances e concede espaço atrás. Atropela quem joga equilibrado, mas se atira contra a retranca e leva contra-ataque.",
                atq:1.46, conc:1.34, def:0.92, k:1.25},
  equilibrado: {rot:"Equilibrado", desc:"Sem bônus e sem risco. Não se atira, então sofre menos contra quem se fecha atrás — a paciência fura o bloqueio.",
                atq:1.06, conc:1.00, def:1.00, k:0.65},
  defensivo:   {rot:"Defensivo",   desc:"Cria pouco e fecha os espaços. Antídoto do ofensivo, mas se desgasta contra quem tem paciência.",
                atq:0.74, conc:0.78, def:1.16, k:1.00}
};

const P = {base:5.0, amp:1.20, k:14, convA:0.23, convB:0.22, convK:15, defA:0.22, defB:0.38, defK:14};

const TEMPO_ORFA = 180000;
const TEMPO_FIM  = 1800000;

const lg    = (x,k) => 1/(1+Math.exp(-x/k));
const clamp = (v,a,b) => Math.min(b, Math.max(a, v));
const outro = s => (s === 1 ? 2 : 1);
/* Arredondamento probabilístico: 2,3 vira 2 em 70% das vezes e 3 em 30%.
   Sem isso, bônus fracionários somem no Math.round e não produzem efeito. */
const arred = x => Math.floor(x) + (Math.random() < (x - Math.floor(x)) ? 1 : 0);

/* ===========================================================================
   ELENCO E LIGAS
   =========================================================================== */
function ligasDisponiveis(){
  const set = new Set();
  for(const p of POS) for(const t of TIERS) for(const j of (ELENCO[p]?.[t] || [])) set.add(j[2]);
  return [...set];
}
const LIGAS_ROT = Object.fromEntries(
  Object.entries(LIGAS || {}).map(([k,v]) => [k, v.rotulo || k]));

function poolDe(pos, tier, ligas){
  const l = ELENCO[pos]?.[tier] || [];
  if(!ligas || !ligas.length) return l;
  return l.filter(j => ligas.includes(j[2]));
}

/* ===========================================================================
   BARALHO — dimensionado pela fórmula: necessários + folga do grupo
   =========================================================================== */
function necessariosPorPosicao(tecnicos){
  const nec = {};
  for(const p of POS) nec[p] = 0;
  for(const t of tecnicos){
    const f = FORMACOES[t.tamanho][t.formacao];
    for(const [p, n] of Object.entries(f.slots)) nec[p] += n;
  }
  return nec;
}

function tamanhoBaralho(tecnicos){
  const nec = necessariosPorPosicao(tecnicos);
  const porGrupo = {};                       // quantas posições ativas em cada grupo
  for(const p of POS) if(nec[p] > 0) porGrupo[GRUPO[p]] = (porGrupo[GRUPO[p]] || 0) + 1;
  const alvo = {};
  for(const p of POS){
    if(nec[p] === 0){ alvo[p] = 0; continue; }
    const g = GRUPO[p];
    alvo[p] = nec[p] + Math.ceil(FOLGA_GRUPO[g] / porGrupo[g]);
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
      if(!c){
        for(const tier of TIERS){
          const livre = poolDe(pos, tier, ligas).find(j => !usados.has(j[0]));
          if(livre){ c = {n:livre[0], ov:livre[1], liga:livre[2], clube:livre[3] || null, tier, pos, lenda: tier === "lenda"}; break; }
        }
      }
      if(!c) continue;                         // pool esgotado: baralho sai menor
      usados.add(c.n); baralho.push(c);
    }
  }
  for(let i = baralho.length-1; i > 0; i--){
    const j = Math.floor(Math.random()*(i+1));
    [baralho[i], baralho[j]] = [baralho[j], baralho[i]];
  }
  return baralho;
}

const distancia = (a,b) => Math.abs(ORDEM_PEN.indexOf(a) - ORDEM_PEN.indexOf(b));
function penalidade(de, para){
  if(de === para) return 0;
  const d = distancia(de, para);
  return (de === "goleiro" || para === "goleiro") ? PEN_GK[d] : PEN_LINHA[d];
}

function vagasLivres(tec){
  const f = FORMACOES[tec.tamanho][tec.formacao].slots;
  return POS.filter(p => (f[p] || 0) > (tec.time[p]?.length || 0));
}
function opcoes(tec, carta){
  return vagasLivres(tec)
    .map(p => ({pos:p, ov: Math.max(15, carta.ov - penalidade(carta.pos, p)), d: distancia(carta.pos, p)}))
    .sort((a,b) => b.ov - a.ov);
}
const totalSlots = tec => Object.values(FORMACOES[tec.tamanho][tec.formacao].slots).reduce((a,b)=>a+b,0);
const escalados  = tec => POS.reduce((s,p) => s + (tec.time[p]?.length || 0), 0);
const completo   = tec => escalados(tec) >= totalSlots(tec);
function todosJogadores(tec){ return POS.flatMap(p => tec.time[p] || []); }
function media(tec){
  const v = todosJogadores(tec).map(j => j.overall);
  return v.length ? v.reduce((a,b)=>a+b,0)/v.length : 0;
}

/* ===========================================================================
   MOTOR DA PARTIDA
   =========================================================================== */
function forca(tec, pesos){
  let s = 0, w = 0;
  for(const p of POS) for(const j of (tec.time[p] || [])){ s += j.overall*pesos[p]; w += pesos[p]; }
  return w ? s/w : 40;
}
const atq = t => forca(t, PESO_ATQ);
const def = t => forca(t, PESO_DEF);
function contaLendas(tec){
  let n = 0;
  for(const p of POS) for(const j of (tec.time[p] || [])) if(j.lenda) n++;
  return Math.min(LENDA_MAX, n);
}

function qtdChances(a, d, meu, adv){
  const f = 0.58 + P.amp*lg(a-d, P.k);
  /* k mede a exposição ao estilo do adversário: quem se atira sofre mais com um
     bloqueio fechado (k alto) e quem tem paciência sofre menos (k baixo).
     É esse expoente que impede o defensivo de ser resposta para tudo. */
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
const goleiroDe  = tec => (tec.time.goleiro || [])[0] || null;
const conversao  = (ov, lenda) => P.convA + P.convB*lg(ov-76, P.convK) + (lenda ? LENDA_CONV : 0);
const defender   = (gk, at, adv) => clamp((P.defA + P.defB*lg(gk-at, P.defK)) * ESTILOS[adv].def, 0.12, 0.70);

const PERDIDAS = [
  a => `${a} chuta cruzado e a bola sai raspando a trave`,
  a => `${a} pega mal na bola e manda por cima`,
  a => `${a} chuta forte e explode no travessão`,
  a => `${a} tenta a cobertura e erra o alvo`,
  a => `${a} finaliza torto de fora da área`,
  a => `${a} cai na área pedindo pênalti e o árbitro manda seguir`
];

function umLance(at, tecAdv, nA, nD, estAdv, min){
  const gk = goleiroDe(tecAdv), gkOv = gk ? gk.overall : 45;
  if(Math.random() >= conversao(at.overall, at.lenda))
    return {min, gol:false, tipo:"perdida", txt:`${PERDIDAS[Math.floor(Math.random()*PERDIDAS.length)](at.nome)} — ${nA}`};
  if(Math.random() < defender(gkOv, at.overall, estAdv))
    return {min, gol:false, tipo:"defesa",
      txt: gk ? `${gk.nome} espalma o chute de ${at.nome} — grande defesa de ${nD}`
              : `A zaga de ${nD} salva em cima da linha`};
  return {min, gol:true, tipo:"gol", txt:`GOL de ${at.nome}! ${nA} balança as redes`};
}

function periodo(sala, de, ate, fator){
  const t1 = sala.t[1], t2 = sala.t[2], e1 = t1.estilo, e2 = t2.estilo;
  const ev = []; let g1 = 0, g2 = 0;
  const c1 = Math.max(0, arred((qtdChances(atq(t1), def(t2), e1, e2) + LENDA_CHANCES*contaLendas(t1)) * fator));
  const c2 = Math.max(0, arred((qtdChances(atq(t2), def(t1), e2, e1) + LENDA_CHANCES*contaLendas(t2)) * fator));
  const faixa = ate - de;
  for(let i=0;i<c1;i++){ const a = sorteiaAtacante(t1); if(!a) break;
    const l = umLance(a, t2, t1.nome, t2.nome, e2, de + Math.floor(Math.random()*faixa) + 1);
    l.time = 1; if(l.gol) g1++; ev.push(l); }
  for(let i=0;i<c2;i++){ const a = sorteiaAtacante(t2); if(!a) break;
    const l = umLance(a, t1, t2.nome, t1.nome, e1, de + Math.floor(Math.random()*faixa) + 1);
    l.time = 2; if(l.gol) g2++; ev.push(l); }
  return {ev: ev.sort((a,b)=>a.min-b.min), g1, g2};
}

function cobradores(tec){
  return POS.filter(p => p !== "goleiro").flatMap(p => tec.time[p] || []).sort((a,b)=>b.overall-a.overall);
}

/* Cobranças narradas: cada penalidade vira um evento com desfecho e descrição. */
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
const TRAVE_PEN = [
  b => `${b} bate na trave. A bola volta para o campo`,
  b => `${b} manda no travessão. O estádio inteiro suspira`,
  b => `${b} bate no pé da trave e a bola sai`
];
const FORA_PEN = [
  b => `${b} manda por cima do travessão`,
  b => `${b} pega mal na bola e joga longe do gol`,
  b => `${b} escorrega na hora da batida e manda para fora`
];
const um = a => a[Math.floor(Math.random()*a.length)];

function penaltis(sala){
  const t1 = sala.t[1], t2 = sala.t[2];
  const c1 = cobradores(t1), c2 = cobradores(t2);
  const gk1 = goleiroDe(t1), gk2 = goleiroDe(t2), ev = [];
  let p1 = 0, p2 = 0;
  if(!c1.length || !c2.length) return {ev, p1: c1.length?1:0, p2: c2.length?1:0};

  const bate = (b, gk, nome, time, rodada) => {
    const gkOv = gk ? gk.overall : 45;
    const gkNome = gk ? gk.nome : "o goleiro";
    const p = clamp(0.60 + 0.26*lg(b.overall + (b.lenda ? LENDA_PENAL : 0) - gkOv, 14), 0.48, 0.92);
    let resultado, txt;
    if(Math.random() < p){
      resultado = "gol"; txt = um(GOL_PEN)(b.nome);
      if(time === 1) p1++; else p2++;
    } else {
      const r = Math.random();
      if(r < 0.60){ resultado = "defesa"; txt = um(DEF_PEN)(b.nome, gkNome); }
      else if(r < 0.75){ resultado = "trave"; txt = um(TRAVE_PEN)(b.nome); }
      else { resultado = "fora"; txt = um(FORA_PEN)(b.nome); }
    }
    ev.push({tipo:"pen", time, rodada, cobrador:b.nome, resultado, txt,
             p1, p2, nomeTime: nome});
    return resultado === "gol";
  };

  /* Encerra a série só quando a diferença é matematicamente irreversível.
     Depois da cobrança de A na rodada r: A ainda tem (4-r) e B tem (5-r).
     Depois da cobrança de B: os dois têm (4-r). */
  for(let r = 0; r < 5; r++){
    bate(c1[r % c1.length], gk2, t1.nome, 1, r+1);
    if(p1 - p2 > 5-r || p2 - p1 > 4-r) break;
    bate(c2[r % c2.length], gk1, t2.nome, 2, r+1);
    if(Math.abs(p1-p2) > 4-r) break;
  }
  let i = 0;
  while(p1 === p2 && i < 40){
    bate(c1[(5+i) % c1.length], gk2, t1.nome, 1, 6+i);
    bate(c2[(5+i) % c2.length], gk1, t2.nome, 2, 6+i);
    i++;
  }
  if(p1 === p2){ if(Math.random() < 0.5) p1++; else p2++; }
  return {ev, p1, p2};
}

function jogarPartida(sala){
  const pt = periodo(sala, 0, 45, 0.5), st = periodo(sala, 45, 90, 0.5);
  let g1 = pt.g1 + st.g1, g2 = pt.g2 + st.g2;
  const linha = [
    {min:0,  tipo:"marco", txt:"Começa a partida"}, ...pt.ev,
    {min:45, tipo:"marco", txt:`Intervalo — ${sala.t[1].nome} ${pt.g1} x ${pt.g2} ${sala.t[2].nome}`}, ...st.ev,
    {min:90, tipo:"marco", txt:`Fim do tempo normal — ${g1} x ${g2}`}
  ];
  let decidido = "tempo normal", pen = null, ate = 90;
  if(g1 === g2){
    const pr = periodo(sala, 90, 120, 0.34);
    g1 += pr.g1; g2 += pr.g2; ate = 120;
    linha.push({min:90, tipo:"marco", txt:"Empate. Vamos à prorrogação"}, ...pr.ev,
               {min:120, tipo:"marco", txt:`Fim da prorrogação — ${g1} x ${g2}`});
    decidido = "prorrogação";
    if(g1 === g2){ pen = penaltis(sala); decidido = "pênaltis"; }
  }
  const venc = pen ? (pen.p1 > pen.p2 ? 1 : 2) : (g1 > g2 ? 1 : 2);
  sala.vitorias[venc]++;
  const precisa = sala.serie > 1 ? Math.ceil((sala.serie+1)/2) : null;
  const campeao = precisa && sala.vitorias[venc] >= precisa ? venc : null;
  sala.res = {wo:false, venc, g1, g2, linha, ate, decidido,
              penLinha: pen ? pen.ev : null,
              pen: pen ? {p1:pen.p1, p2:pen.p2} : null,
              estilos: {1:sala.t[1].estilo, 2:sala.t[2].estilo},
              times: {1: snapshotTime(sala.t[1]), 2: snapshotTime(sala.t[2])},
              serie: {atual: sala.jogo, total: sala.serie, precisa,
                      vitorias: {...sala.vitorias}, campeao}};
  sala.status = "partida";
  transmitir(sala);
  agendarLimpeza(sala, TEMPO_FIM);
}
const snapshotTime = tec => ({nome:tec.nome, time: JSON.parse(JSON.stringify(tec.time)),
  formacao: tec.formacao, tamanho: tec.tamanho, media: Math.round(media(tec)),
  lendas: contaLendasBruto(tec), saldo: tec.saldo, gasto: tec.gasto});

/* ===========================================================================
   SALAS
   =========================================================================== */
const salas = new Map();
function gerarCodigo(){
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c; do { c = ""; for(let i=0;i<6;i++) c += a[Math.floor(Math.random()*a.length)]; } while(salas.has(c));
  return c;
}
const gerarToken = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

function tecnico(nome, orc, tamanho, formacao){
  return {nome, saldo:orc, gasto:0, time:{}, passou:false, estilo:null, online:true,
          tamanho, formacao, pronto:false};
}

function criarSala(cfg){
  const codigo = gerarCodigo();
  const sala = {
    codigo, orc: cfg.orc, tamanho: cfg.tamanho, ligas: cfg.ligas, serie: cfg.serie,
    velocidade: cfg.velocidade,
    status: "esperando",          // esperando | leilao | tatica | partida | fim
    fase: "lance",                // lance | escalar
    baralho: [], idx: 0,
    t: {1: tecnico(cfg.nome, cfg.orc, cfg.tamanho, cfg.formacao), 2: null},
    sockets: {1:null, 2:null}, tokens: {1:null, 2:null},
    lance: 0, lanceDe: null, pend: null, log: [], res: null,
    jogo: 1, vitorias: {1:0, 2:0}, revanche: {1:false, 2:false},
    timerLimpeza: null
  };
  salas.set(codigo, sala);
  return sala;
}
function apagarSala(s){ if(s.timerLimpeza) clearTimeout(s.timerLimpeza); salas.delete(s.codigo); }
function agendarLimpeza(s, ms){ if(s.timerLimpeza) clearTimeout(s.timerLimpeza); s.timerLimpeza = setTimeout(()=>apagarSala(s), ms); }
function cancelarLimpeza(s){ if(s.timerLimpeza){ clearTimeout(s.timerLimpeza); s.timerLimpeza = null; } }

function contaLendasBruto(tec){
  let n = 0;
  for(const p of POS) for(const j of (tec.time[p] || [])) if(j.lenda) n++;
  return n;
}
const publicoTec = t => t && ({
  nome:t.nome, saldo:t.saldo, gasto:t.gasto, time:t.time, passou:t.passou, online:t.online,
  tamanho:t.tamanho, formacao:t.formacao, slots: FORMACOES[t.tamanho][t.formacao].slots,
  estiloEscolhido: !!t.estilo, revanche: false, media: Math.round(media(t)), lendas: contaLendasBruto(t),
  escalados: escalados(t), total: totalSlots(t)
});

function estadoPublico(sala){
  const c = sala.baralho[sala.idx] || null;
  return {
    codigo:sala.codigo, orc:sala.orc, tamanho:sala.tamanho, ligas:sala.ligas, velocidade:sala.velocidade,
    status:sala.status, fase:sala.fase,
    carta:c, idx:sala.idx, total:sala.baralho.length,
    restamMesmaPos: c ? sala.baralho.slice(sala.idx+1).filter(x => x.pos === c.pos).length : 0,
    lance:sala.lance, lanceDe:sala.lanceDe,
    pend: sala.pend ? {slot:sala.pend.slot, carta:sala.pend.carta, ops:sala.pend.ops} : null,
    log: sala.log.slice(0,50), res: sala.res,
    serie: {atual:sala.jogo, total:sala.serie, vitorias:{...sala.vitorias},
            precisa: sala.serie > 1 ? Math.ceil((sala.serie+1)/2) : null, revanche:{...sala.revanche}},
    t: {1: publicoTec(sala.t[1]), 2: publicoTec(sala.t[2])}
  };
}
const transmitir = sala => io.to(sala.codigo).emit('estado', estadoPublico(sala));

/* ===========================================================================
   LEILÃO
   =========================================================================== */
function iniciarLeilao(sala){
  sala.baralho = montarBaralho([sala.t[1], sala.t[2]], sala.ligas);
  sala.idx = 0; sala.log = []; sala.res = null;
  sala.t[1].time = {}; sala.t[2].time = {};
  sala.t[1].saldo = sala.orc; sala.t[2].saldo = sala.orc;
  sala.t[1].gasto = 0; sala.t[2].gasto = 0;
  sala.t[1].estilo = null; sala.t[2].estilo = null;
  sala.revanche = {1:false, 2:false};
  sala.status = "leilao";
  prepararCarta(sala);
}
function prepararCarta(sala){
  sala.lance = 0; sala.lanceDe = null; sala.fase = "lance"; sala.pend = null;
  sala.t[1].passou = completo(sala.t[1]);
  sala.t[2].passou = completo(sala.t[2]);
}

function darLance(sala, slot, valor){
  if(sala.status !== "leilao" || sala.fase !== "lance") return "O leilão não está aberto.";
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
  if(sala.lanceDe === slot) return "Você está na frente. Não dá para passar agora.";
  sala.t[slot].passou = true;
  conferir(sala);
  return null;
}
function conferir(sala){
  const fim = sala.lanceDe ? sala.t[outro(sala.lanceDe)].passou
                           : (sala.t[1].passou && sala.t[2].passou);
  if(fim) arrematar(sala);
}
function arrematar(sala){
  const c = sala.baralho[sala.idx];
  if(!sala.lanceDe){
    sala.log.unshift({txt:`${nomeCarta(c)} — ${ROT[c.pos]} — sem lances, saiu do mercado`, tier:"nada"});
    avancar(sala); return;
  }
  const tec = sala.t[sala.lanceDe];
  tec.saldo -= sala.lance; tec.gasto += sala.lance;
  sala.log.unshift({txt:`${nomeCarta(c)} (${c.ov} OVR) arrematado por ${tec.nome} a ${sala.lance} mi`, tier:c.tier});
  const ops = opcoes(tec, c);
  if(!ops.length){ avancar(sala); return; }
  sala.pend = {slot:sala.lanceDe, carta:c, ops};
  if(ops.length === 1){ finalizar(sala, ops[0]); return; }
  sala.fase = "escalar";
  transmitir(sala);
}
const nomeCarta = c => c.clube ? `${c.n} (${c.clube})` : c.n;

function finalizar(sala, op){
  const c = sala.pend.carta, tec = sala.t[sala.pend.slot];
  (tec.time[op.pos] = tec.time[op.pos] || []).push({
    nome:c.n, clube:c.clube, tier:c.tier, lenda: !!c.lenda,
    overall:op.ov, ovOrig:c.ov, posOrig:c.pos, fora: op.d > 0});
  sala.log.unshift({
    txt: op.d > 0 ? `${c.n} escalado como ${ROT[op.pos]} — fora de posição, ${c.ov} vira ${op.ov} OVR`
                  : `${c.n} escalado como ${ROT[op.pos]} — posição natural`, tier:c.tier});
  sala.fase = "lance"; sala.pend = null;
  avancar(sala);
}
function avancar(sala){
  if(sala.log.length > 80) sala.log.length = 80;
  sala.idx++;
  if((completo(sala.t[1]) && completo(sala.t[2])) || sala.idx >= sala.baralho.length){
    encerrarLeilao(sala); return;
  }
  prepararCarta(sala);
  transmitir(sala);
}
function encerrarLeilao(sala){
  const a = escalados(sala.t[1]), b = escalados(sala.t[2]);
  const ta = totalSlots(sala.t[1]), tb = totalSlots(sala.t[2]);
  if(a < ta || b < tb){
    let venc = null, motivo;
    const faltaA = ta - a, faltaB = tb - b;
    if(faltaA === faltaB){
      const ma = media(sala.t[1]), mb = media(sala.t[2]);
      venc = ma > mb ? 1 : mb > ma ? 2 : null;
      motivo = `Os dois terminaram incompletos — ${sala.t[1].nome} com ${a} de ${ta}, ${sala.t[2].nome} com ${b} de ${tb}. ` +
               (venc ? `Decidido pelo elenco de maior overall médio.` : `Mesmo overall médio: empate técnico.`);
    } else {
      venc = faltaA < faltaB ? 1 : 2;
      const perd = sala.t[outro(venc)];
      motivo = `${perd.nome} não completou o time — faltaram ${Math.max(faltaA,faltaB)} posições. Time incompleto perde por W.O.`;
    }
    if(venc) sala.vitorias[venc]++;
    const precisa = sala.serie > 1 ? Math.ceil((sala.serie+1)/2) : null;
    sala.status = "fim";
    sala.res = {wo:true, venc, motivo,
      times: {1:snapshotTime(sala.t[1]), 2:snapshotTime(sala.t[2])},
      serie: {atual:sala.jogo, total:sala.serie, precisa, vitorias:{...sala.vitorias},
              campeao: precisa && venc && sala.vitorias[venc] >= precisa ? venc : null}};
    transmitir(sala);
    agendarLimpeza(sala, TEMPO_FIM);
    return;
  }
  sala.status = "tatica";
  transmitir(sala);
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
const validaFormacao = (tam, f) => FORMACOES[tam] && FORMACOES[tam][f] ? f : Object.keys(FORMACOES[tam])[0];

io.on('connection', (socket) => {

  socket.emit('config', {
    formacoes: FORMACOES, estilos: ESTILOS, posicoes: POS, rotulos: ROT,
    ligas: ligasDisponiveis().map(l => ({chave:l, rot: LIGAS_ROT[l] || l}))
  });

  socket.on('criarSala', (d, cb) => {
    try{
      const nome = String(d?.nome || '').trim().slice(0,24) || 'Técnico 1';
      const orc  = Math.max(20, Math.min(9999, parseInt(d?.orc, 10) || 100));
      const tamanho = [5,7,11].includes(Number(d?.tamanho)) ? Number(d.tamanho) : 5;
      const formacao = validaFormacao(tamanho, d?.formacao);
      const serie = [1,3,5,7].includes(Number(d?.serie)) ? Number(d.serie) : 1;
      const velocidade = ['lento','normal','rapido'].includes(d?.velocidade) ? d.velocidade : 'normal';
      const todas = ligasDisponiveis();
      let ligas = Array.isArray(d?.ligas) ? d.ligas.filter(l => todas.includes(l)) : [];
      if(!ligas.length) ligas = todas;
      const sala = criarSala({nome, orc, tamanho, formacao, ligas, serie, velocidade});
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
      const nome = String(d?.nome || '').trim().slice(0,24) || 'Técnico 2';
      const sala = salas.get(codigo);
      if(!sala) return cb?.({ok:false, erro:'Sala não encontrada. Confira o código.'});
      if(sala.status !== 'esperando') return cb?.({ok:false, erro:'Essa sala já tem dois técnicos.'});
      const formacao = validaFormacao(sala.tamanho, d?.formacao);
      sala.t[2] = tecnico(nome, sala.orc, sala.tamanho, formacao);
      sala.sockets[2] = socket.id; sala.tokens[2] = gerarToken();
      socket.data.codigo = codigo; socket.data.slot = 2;
      socket.join(codigo);
      cancelarLimpeza(sala);
      iniciarLeilao(sala);
      cb?.({ok:true, codigo, slot:2, token:sala.tokens[2]});
      transmitir(sala);
    }catch(e){ cb?.({ok:false, erro:'Não consegui entrar.'}); }
  });

  socket.on('reconectar', (d, cb) => {
    const sala = salas.get(String(d?.codigo || '').toUpperCase());
    if(!sala) return cb?.({ok:false, erro:'Sala não existe mais.'});
    const slot = Number(d?.slot);
    if(slot !== 1 && slot !== 2) return cb?.({ok:false, erro:'Cadeira inválida.'});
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
    if(s.t[1].estilo && s.t[2].estilo) jogarPartida(s);
    else transmitir(s);
  });

  socket.on('revanche', (d) => {
    const s = acheSala(socket); if(!s) return;
    if(s.status !== 'partida' && s.status !== 'fim') return;
    const novaSerie = !!d?.novaSerie;
    if(s.res?.serie?.campeao && !novaSerie) return;   // título fechado: só nova série
    s.revanche[socket.data.slot] = novaSerie ? 'nova' : true;
    if(s.revanche[1] && s.revanche[2]){
      if(s.revanche[1] === 'nova' || s.revanche[2] === 'nova'){
        s.vitorias = {1:0, 2:0}; s.jogo = 1;
      } else s.jogo++;
      cancelarLimpeza(s);
      iniciarLeilao(s);
    }
    transmitir(s);
  });

  /* Solta a cadeira: quem sai para o menu não é reconectado por engano. */
  socket.on('sair', () => {
    const s = salas.get(socket.data.codigo); if(!s) return;
    const slot = socket.data.slot;
    if(s.sockets[slot] !== socket.id) return;
    s.tokens[slot] = null;
    s.sockets[slot] = null;
    if(s.t[slot]) s.t[slot].online = false;
    socket.leave(s.codigo);
    socket.data.codigo = null; socket.data.slot = null;
    transmitir(s);
    if(!s.sockets[1] && !s.sockets[2]) agendarLimpeza(s, 15000);
  });

  /* Espiar a sala antes de entrar, para o convidado escolher a formação certa. */
  socket.on('espiar', (d, cb) => {
    const s = salas.get(String(d?.codigo || '').trim().toUpperCase());
    if(!s) return cb?.({ok:false, erro:'Sala não encontrada.'});
    cb?.({ok:true, tamanho:s.tamanho, orc:s.orc, serie:s.serie, ligas:s.ligas,
          velocidade:s.velocidade, cheia: s.status !== 'esperando', anfitriao: s.t[1]?.nome || '',
          formacaoAnfitriao: s.t[1]?.formacao || null});
  });

  socket.on('disconnect', () => {
    const s = salas.get(socket.data.codigo); if(!s) return;
    const slot = socket.data.slot;
    if(s.sockets[slot] !== socket.id) return;
    s.sockets[slot] = null;
    if(s.t[slot]) s.t[slot].online = false;
    transmitir(s);
    if(!s.sockets[1] && !s.sockets[2]) agendarLimpeza(s, TEMPO_ORFA);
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
    console.log(`  ${n} jogadores, ${POS.length} posições, ligas: ${ligasDisponiveis().join(', ')}\n`);
  });
}

module.exports = {montarBaralho, tamanhoBaralho, necessariosPorPosicao, criarSala, iniciarLeilao,
  darLance, passar, finalizar, opcoes, jogarPartida, salas, POS, FORMACOES, ESTILOS,
  completo, escalados, totalSlots, media, ligasDisponiveis};
