'use strict';

/* ===========================================================================
   LEILÃO DE FUTEBOL — SERVIDOR
   Todas as regras rodam aqui. O navegador só manda intenções e desenha.
   =========================================================================== */

const express = require('express');
const http    = require('http');
const os      = require('os');
const path    = require('path');
const { Server } = require('socket.io');

const PORTA = process.env.PORT || 3000;
const app = express();
const servidor = http.createServer(app);
const io = new Server(servidor, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));
app.get('/saude', (_, res) => res.send('ok'));

/* ===========================================================================
   ELENCO — 150 jogadores. Para editar o jogo, mexa só aqui.
   =========================================================================== */
const ELENCO={"goleiro":{"craque":[["Lev Yashin",96],["Gianluigi Buffon",95],["Manuel Neuer",94],["Iker Casillas",93],["Dino Zoff",92],["Oliver Kahn",92],["Peter Schmeichel",91],["Gordon Banks",91],["Alisson Becker",90],["Rogério Ceni",89]],"mediano":[["Marc-André ter Stegen",86],["Emiliano Martínez",85],["Ederson",84],["Wojciech Szczesny",83],["Cláudio Taffarel",83],["Yann Sommer",81],["Cássio",81],["Fábio",80],["Rui Patrício",79],["Wéverton",78]],"bagre":[["Vanderlei",68],["Marcelo Lomba",66],["Muriel",65],["Ivan",64],["Douglas Friedrich",63],["Renan Ribeiro",63],["Loris Karius",62],["Jandrei",62],["Alex Muralha",58],["Sidão",57]]},"zagueiro":{"craque":[["Franz Beckenbauer",96],["Paolo Maldini",95],["Franco Baresi",94],["Fabio Cannavaro",93],["Alessandro Nesta",92],["Sergio Ramos",92],["Virgil van Dijk",92],["Thiago Silva",90],["Marquinhos",89],["Lúcio",89]],"mediano":[["Rúben Dias",87],["Aldair",86],["William Saliba",85],["Gabriel Magalhães",84],["Éder Militão",84],["Miranda",82],["Gustavo Gómez",82],["David Luiz",81],["Léo Ortiz",78],["Harry Maguire",77]],"bagre":[["Fabrício Bruno",71],["Léo Pereira",71],["Vitão",70],["Manoel",68],["Wallace",67],["Anderson Martins",66],["Digão",65],["Robert Renan",64],["Werley",63],["Paulão",62]]},"meia":{"craque":[["Diego Maradona",98],["Zinedine Zidane",96],["Zico",94],["Michel Platini",94],["Andrés Iniesta",93],["Xavi Hernández",93],["Sócrates",92],["Luka Modric",92],["Kevin De Bruyne",92],["Rivelino",91]],"mediano":[["Giorgian De Arrascaeta",85],["Philippe Coutinho",84],["Oscar",83],["Lucas Paquetá",82],["Renato Augusto",82],["James Rodríguez",82],["Raphael Veiga",81],["Everton Ribeiro",81],["Paulo Henrique Ganso",78],["Gustavo Scarpa",78]],"bagre":[["Jean Lucas",70],["Wesley",68],["Pepê",68],["Gustavo Mosquito",67],["Nathan",66],["Lucas Lima",66],["Luan",65],["Carlos Eduardo",64],["Matheus Fernandes",64],["Thonny Anderson",62]]},"ponta":{"craque":[["Lionel Messi",99],["Garrincha",97],["Cristiano Ronaldo",96],["Ronaldinho Gaúcho",95],["Kylian Mbappé",94],["George Best",94],["Neymar Jr",92],["Jairzinho",92],["Arjen Robben",91],["Vinícius Júnior",90]],"mediano":[["Raphinha",87],["Ángel Di María",86],["Bukayo Saka",86],["Rodrygo",85],["Sadio Mané",85],["Luís Nani",82],["Willian",82],["Douglas Costa",81],["Everton Cebolinha",78],["Antony",76]],"bagre":[["Michael",70],["Vitinho",68],["Jean Pyerre",68],["Yony González",66],["Berrío",64],["Marrony",63],["Negueba",62],["Chiquinho",62],["Wesley Natã",61],["Lulinha",60]]},"centroavante":{"craque":[["Pelé",99],["Ronaldo Fenômeno",97],["Alfredo Di Stéfano",96],["Johan Cruyff",96],["Romário",95],["Marco van Basten",94],["Gerd Müller",94],["Erling Haaland",93],["Thierry Henry",93],["Robert Lewandowski",92]],"mediano":[["Harry Kane",87],["Karim Benzema",87],["Luis Suárez",86],["Victor Osimhen",85],["Hulk",84],["Pedro",83],["Diego Costa",82],["Gabriel Barbosa",82],["Richarlison",78],["Enner Valencia",77]],"bagre":[["Alexandre Pato",71],["Miguel Borja",71],["Deyverson",70],["Wellington Paulista",70],["Willian Bigode",68],["Jô",66],["Pablo",66],["Kayke",64],["Bruno Rodrigues",62],["Ribamar",58]]}};

const POS = ["goleiro","zagueiro","meia","ponta","centroavante"];
const ROT = {goleiro:"Goleiro",zagueiro:"Zagueiro",meia:"Meia",ponta:"Ponta",centroavante:"Centroavante"};
const TIERS = ["craque","mediano","bagre"];

const PEN_GK    = {1:45, 2:55, 3:65, 4:75};
const PEN_LINHA = {1:12, 2:28, 3:48};

const PESO_ATQ = {centroavante:1.00, ponta:0.85, meia:0.62, zagueiro:0.18, goleiro:0};
const PESO_DEF = {zagueiro:1.00, meia:0.45, ponta:0.14, centroavante:0.05, goleiro:0};

const ESTILOS = {
  ofensivo:    {rot:"Ofensivo",    chances:1.32, defesa:0.80},
  equilibrado: {rot:"Equilibrado", chances:1.00, defesa:1.00},
  defensivo:   {rot:"Defensivo",   chances:0.74, defesa:1.22}
};

const P = {base:5.0, amp:1.20, k:14, convA:0.23, convB:0.22, convK:15, defA:0.22, defB:0.38, defK:14};

const TEMPO_ORFA = 120000;   // sala sem ninguém morre em 2 min
const TEMPO_FIM  = 900000;   // sala encerrada morre em 15 min

const lg    = (x,k) => 1/(1+Math.exp(-x/k));
const clamp = (v,a,b) => Math.min(b, Math.max(a, v));
const outro = s => (s === 1 ? 2 : 1);

/* ===========================================================================
   BARALHO
   =========================================================================== */
function sorteiaTier(){
  const r = Math.random();
  return r < 1/3 ? "craque" : r > 2/3 ? "bagre" : "mediano";
}

function montarBaralho(){
  const usados = new Set(), baralho = [];
  for(const pos of POS){
    for(let i=0;i<3;i++){
      let c = null;
      for(let t=0;t<60 && !c;t++){
        const tier = sorteiaTier(), lista = ELENCO[pos][tier];
        const j = lista[Math.floor(Math.random()*lista.length)];
        if(!usados.has(j[0])) c = {n:j[0], ov:j[1], tier, pos};
      }
      if(!c) for(const tier of TIERS){
        const livre = ELENCO[pos][tier].find(j => !usados.has(j[0]));
        if(livre){ c = {n:livre[0], ov:livre[1], tier, pos}; break; }
      }
      if(c){ usados.add(c.n); baralho.push(c); }
    }
  }
  for(let i=baralho.length-1;i>0;i--){
    const j = Math.floor(Math.random()*(i+1));
    [baralho[i], baralho[j]] = [baralho[j], baralho[i]];
  }
  return baralho;
}

const distancia = (a,b) => Math.abs(POS.indexOf(a) - POS.indexOf(b));

function penalidade(de, para){
  if(de === para) return 0;
  const d = distancia(de, para);
  return (de === "goleiro" || para === "goleiro") ? PEN_GK[d] : PEN_LINHA[d];
}

function opcoes(tec, carta){
  return POS.filter(p => !tec.time[p])
    .map(p => ({pos:p, ov: Math.max(15, carta.ov - penalidade(carta.pos, p)), d: distancia(carta.pos, p)}))
    .sort((a,b) => b.ov - a.ov);
}

const completo = t => Object.keys(t.time).length >= 5;
const media = t => { const v = Object.values(t.time).map(j=>j.overall); return v.length ? v.reduce((a,b)=>a+b,0)/v.length : 0; };

/* ===========================================================================
   MOTOR DA PARTIDA
   =========================================================================== */
function forca(time, pesos){
  let s=0, w=0;
  for(const p of POS){ const j = time[p]; if(!j) continue; s += j.overall*pesos[p]; w += pesos[p]; }
  return w ? s/w : 40;
}
const atq = t => forca(t, PESO_ATQ);
const def = t => forca(t, PESO_DEF);

function qtdChances(a, d, meu, adv){
  const f = 0.58 + P.amp*lg(a-d, P.k);
  const b = P.base * f * ESTILOS[meu].chances * (2 - ESTILOS[adv].defesa);
  return Math.max(1, Math.round(b + (Math.random()-0.5)*3));
}

function sorteiaAtacante(time){
  const c = POS.filter(p => p!=="goleiro" && time[p])
    .map(p => ({j:time[p], w: PESO_ATQ[p]*(0.5 + time[p].overall/110)}));
  const t = c.reduce((s,x)=>s+x.w, 0);
  if(!t) return null;
  let r = Math.random()*t;
  for(const x of c){ if(r < x.w) return x.j; r -= x.w; }
  return c[c.length-1].j;
}

const conversao = ov => P.convA + P.convB*lg(ov-76, P.convK);
const defender  = (gk, at, adv) => clamp((P.defA + P.defB*lg(gk-at, P.defK)) * ESTILOS[adv].defesa, 0.12, 0.70);

const PERDIDAS = [
  a => `${a} chuta cruzado e a bola sai raspando a trave`,
  a => `${a} pega mal na bola e manda por cima`,
  a => `${a} chuta forte e explode no travessão`,
  a => `${a} tenta a cobertura e erra o alvo`,
  a => `${a} finaliza torto de fora da área`,
  a => `${a} cai na área pedindo pênalti e o árbitro manda seguir`
];

function umLance(at, timeAdv, nA, nD, estAdv, min){
  const gk = timeAdv.goleiro, gkOv = gk ? gk.overall : 45;
  if(Math.random() >= conversao(at.overall))
    return {min, gol:false, tipo:"perdida", txt:`${PERDIDAS[Math.floor(Math.random()*PERDIDAS.length)](at.nome)} — ${nA}`};
  if(Math.random() < defender(gkOv, at.overall, estAdv))
    return {min, gol:false, tipo:"defesa",
      txt: gk ? `${gk.nome} espalma o chute de ${at.nome} — grande defesa de ${nD}`
              : `A zaga de ${nD} salva em cima da linha`};
  return {min, gol:true, tipo:"gol", txt:`GOL de ${at.nome}! ${nA} balança as redes`};
}

function periodo(sala, de, ate, fator){
  const t1 = sala.t[1], t2 = sala.t[2], e1 = t1.estilo, e2 = t2.estilo;
  const ev = []; let g1=0, g2=0;
  const c1 = Math.round(qtdChances(atq(t1.time), def(t2.time), e1, e2) * fator);
  const c2 = Math.round(qtdChances(atq(t2.time), def(t1.time), e2, e1) * fator);
  const faixa = ate - de;
  for(let i=0;i<c1;i++){
    const a = sorteiaAtacante(t1.time); if(!a) break;
    const l = umLance(a, t2.time, t1.nome, t2.nome, e2, de + Math.floor(Math.random()*faixa) + 1);
    l.time = 1; if(l.gol) g1++; ev.push(l);
  }
  for(let i=0;i<c2;i++){
    const a = sorteiaAtacante(t2.time); if(!a) break;
    const l = umLance(a, t1.time, t2.nome, t1.nome, e1, de + Math.floor(Math.random()*faixa) + 1);
    l.time = 2; if(l.gol) g2++; ev.push(l);
  }
  return {ev: ev.sort((a,b)=>a.min-b.min), g1, g2};
}

const cobradores = time => POS.filter(p => p!=="goleiro" && time[p]).map(p => time[p]).sort((a,b)=>b.overall-a.overall);

function penaltis(sala){
  const t1 = sala.t[1], t2 = sala.t[2];
  const c1 = cobradores(t1.time), c2 = cobradores(t2.time);
  const gk1 = t1.time.goleiro, gk2 = t2.time.goleiro, ev = [];
  let p1=0, p2=0;
  const bate = (b, gk, nome, time) => {
    const gkOv = gk ? gk.overall : 45;
    const fez = Math.random() < clamp(0.60 + 0.26*lg(b.overall-gkOv, 14), 0.48, 0.92);
    ev.push({tipo:"pen", time, txt: fez ? `${b.nome} (${nome}) bate firme e converte`
                                        : `${b.nome} (${nome}) para em ${gk ? gk.nome : "o goleiro"}`});
    return fez;
  };
  for(let r=0;r<5;r++){
    if(bate(c1[r % c1.length], gk2, t1.nome, 1)) p1++;
    if(bate(c2[r % c2.length], gk1, t2.nome, 2)) p2++;
    if(Math.abs(p1-p2) > 4-r) break;
  }
  let i=0;
  while(p1 === p2 && i < 40){
    const a = bate(c1[(5+i) % c1.length], gk2, t1.nome, 1);
    const b = bate(c2[(5+i) % c2.length], gk1, t2.nome, 2);
    if(a) p1++; if(b) p2++; i++;
  }
  if(p1 === p2){ if(Math.random() < 0.5) p1++; else p2++; }
  return {ev, p1, p2};
}

function jogarPartida(sala){
  const pt = periodo(sala, 0, 45, 0.5), st = periodo(sala, 45, 90, 0.5);
  let g1 = pt.g1 + st.g1, g2 = pt.g2 + st.g2;
  const linha = [
    {min:0, tipo:"marco", txt:"Começa a partida"},
    ...pt.ev,
    {min:45, tipo:"marco", txt:`Intervalo — ${sala.t[1].nome} ${pt.g1} x ${pt.g2} ${sala.t[2].nome}`},
    ...st.ev,
    {min:90, tipo:"marco", txt:`Fim do tempo normal — ${g1} x ${g2}`}
  ];
  let decidido = "tempo normal", pen = null;
  if(g1 === g2){
    const pr = periodo(sala, 90, 120, 0.34);
    g1 += pr.g1; g2 += pr.g2;
    linha.push({min:90, tipo:"marco", txt:"Empate. Vamos à prorrogação"});
    linha.push(...pr.ev);
    linha.push({min:120, tipo:"marco", txt:`Fim da prorrogação — ${g1} x ${g2}`});
    decidido = "prorrogação";
    if(g1 === g2){
      pen = penaltis(sala);
      linha.push({min:120, tipo:"marco", txt:"Decisão por pênaltis"});
      pen.ev.forEach(e => linha.push({min:120, tipo:"pen", time:e.time, txt:e.txt}));
      linha.push({min:120, tipo:"marco", txt:`Pênaltis: ${pen.p1} x ${pen.p2}`});
      decidido = "pênaltis";
    }
  }
  const venc = pen ? (pen.p1 > pen.p2 ? 1 : 2) : (g1 > g2 ? 1 : 2);
  sala.res = {wo:false, venc, g1, g2, linha, decidido,
    pen: pen ? {p1:pen.p1, p2:pen.p2} : null,
    estilos: {1: sala.t[1].estilo, 2: sala.t[2].estilo}};
  sala.status = "partida";
  transmitir(sala);
  agendarLimpeza(sala, TEMPO_FIM);
}

/* ===========================================================================
   SALAS
   =========================================================================== */
const salas = new Map();

function gerarCodigo(){
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c;
  do { c = ""; for(let i=0;i<6;i++) c += a[Math.floor(Math.random()*a.length)]; }
  while(salas.has(c));
  return c;
}
const gerarToken = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

const tecnico = (nome, orc) => ({nome, saldo:orc, gasto:0, time:{}, passou:false, estilo:null, online:true});

function criarSala(nome, orc){
  const codigo = gerarCodigo();
  const sala = {
    codigo, orc,
    status: "esperando",             // esperando | leilao | tatica | partida | fim
    fase: "lance",                   // lance | escalar
    baralho: montarBaralho(), idx: 0,
    t: {1: tecnico(nome, orc), 2: null},
    sockets: {1:null, 2:null}, tokens: {1:null, 2:null},
    lance: 0, lanceDe: null, pend: null,
    log: [], res: null, timerLimpeza: null
  };
  salas.set(codigo, sala);
  return sala;
}

function apagarSala(sala){
  if(sala.timerLimpeza) clearTimeout(sala.timerLimpeza);
  salas.delete(sala.codigo);
}
function agendarLimpeza(sala, ms){
  if(sala.timerLimpeza) clearTimeout(sala.timerLimpeza);
  sala.timerLimpeza = setTimeout(() => apagarSala(sala), ms);
}
function cancelarLimpeza(sala){
  if(sala.timerLimpeza){ clearTimeout(sala.timerLimpeza); sala.timerLimpeza = null; }
}

const publicoTec = t => t && ({
  nome:t.nome, saldo:t.saldo, gasto:t.gasto, time:t.time,
  passou:t.passou, online:t.online,
  estiloEscolhido: !!t.estilo,
  media: Math.round(media(t))
});

function estadoPublico(sala){
  return {
    codigo: sala.codigo, orc: sala.orc, status: sala.status, fase: sala.fase,
    carta: sala.baralho[sala.idx] || null,
    idx: sala.idx, total: sala.baralho.length,
    restamMesmaPos: sala.baralho.slice(sala.idx+1).filter(c => sala.baralho[sala.idx] && c.pos === sala.baralho[sala.idx].pos).length,
    lance: sala.lance, lanceDe: sala.lanceDe,
    pend: sala.pend ? {slot:sala.pend.slot, carta:sala.pend.carta, ops:sala.pend.ops} : null,
    log: sala.log.slice(0, 50),
    res: sala.res,
    t: {1: publicoTec(sala.t[1]), 2: publicoTec(sala.t[2])}
  };
}
const transmitir = sala => io.to(sala.codigo).emit('estado', estadoPublico(sala));

/* ===========================================================================
   REGRAS DO LEILÃO
   =========================================================================== */
function prepararCarta(sala){
  sala.lance = 0; sala.lanceDe = null; sala.fase = "lance";
  sala.t[1].passou = completo(sala.t[1]);
  sala.t[2].passou = completo(sala.t[2]);
}

function darLance(sala, slot, valor){
  if(sala.status !== "leilao" || sala.fase !== "lance") return "O leilão não está aberto.";
  const t = sala.t[slot];
  const v = Math.floor(Number(valor));
  if(!Number.isFinite(v) || v < 1) return "Valor inválido.";
  if(completo(t))    return "Seu time já está completo.";
  if(t.passou)       return "Você passou nesta carta. Passar é definitivo.";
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
  let fim;
  if(sala.lanceDe) fim = sala.t[outro(sala.lanceDe)].passou;
  else fim = sala.t[1].passou && sala.t[2].passou;
  if(fim) arrematar(sala);
}

function arrematar(sala){
  const c = sala.baralho[sala.idx];
  if(!sala.lanceDe){
    sala.log.unshift({txt:`${c.n} (${c.ov} OVR, ${ROT[c.pos]}) — sem lances, saiu do mercado`, tier:"nada"});
    avancar(sala); return;
  }
  const tec = sala.t[sala.lanceDe];
  tec.saldo -= sala.lance; tec.gasto += sala.lance;
  sala.log.unshift({txt:`${c.n} (${c.ov} OVR) arrematado por ${tec.nome} a ${sala.lance} mi`, tier:c.tier});
  const ops = opcoes(tec, c);
  if(ops.length === 0){ avancar(sala); return; }
  sala.pend = {slot: sala.lanceDe, carta: c, ops};
  if(ops.length === 1){ finalizar(sala, ops[0]); return; }
  sala.fase = "escalar";
  transmitir(sala);
}

function finalizar(sala, op){
  const c = sala.pend.carta, tec = sala.t[sala.pend.slot];
  tec.time[op.pos] = {nome:c.n, tier:c.tier, overall:op.ov, ovOrig:c.ov, posOrig:c.pos, fora: op.d > 0};
  sala.log.unshift({
    txt: op.d > 0 ? `${c.n} escalado como ${ROT[op.pos]} — fora de posição, ${c.ov} vira ${op.ov} OVR`
                  : `${c.n} escalado como ${ROT[op.pos]} — posição natural`,
    tier: c.tier});
  sala.fase = "lance"; sala.pend = null;
  avancar(sala);
}

function avancar(sala){
  if(sala.log.length > 60) sala.log.length = 60;
  sala.idx++; sala.lance = 0; sala.lanceDe = null; sala.fase = "lance"; sala.pend = null;
  if((completo(sala.t[1]) && completo(sala.t[2])) || sala.idx >= sala.baralho.length){
    encerrarLeilao(sala); return;
  }
  prepararCarta(sala);
  transmitir(sala);
}

function encerrarLeilao(sala){
  const a = Object.keys(sala.t[1].time).length, b = Object.keys(sala.t[2].time).length;
  if(a < 5 || b < 5){
    let venc = null, motivo;
    if(a === b){
      const ma = media(sala.t[1]), mb = media(sala.t[2]);
      venc = ma > mb ? 1 : mb > ma ? 2 : null;
      motivo = `Os dois terminaram incompletos — ${sala.t[1].nome} com ${a} de 5, ${sala.t[2].nome} com ${b} de 5. ` +
               (venc ? `Decidido pelo elenco de maior overall médio.` : `Mesmo overall médio: empate técnico.`);
    } else {
      venc = a > b ? 1 : 2;
      const perd = sala.t[outro(venc)];
      const faltam = POS.filter(p => !perd.time[p]).map(p => ROT[p]);
      motivo = `${perd.nome} não completou o time. Faltou escalar: ${faltam.join(", ")}. Time incompleto perde por W.O.`;
    }
    sala.status = "fim";
    sala.res = {wo:true, venc, motivo};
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
  const sala = salas.get(socket.data.codigo);
  if(!sala || !socket.data.slot) return null;
  if(sala.sockets[socket.data.slot] !== socket.id) return null;
  return sala;
}

io.on('connection', (socket) => {

  socket.on('criarSala', (d, cb) => {
    try{
      const nome = String(d?.nome || '').trim().slice(0,24) || 'Técnico 1';
      const orc  = Math.max(20, Math.min(999, parseInt(d?.orc, 10) || 100));
      const sala = criarSala(nome, orc);
      sala.sockets[1] = socket.id;
      sala.tokens[1] = gerarToken();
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
      if(!sala)                    return cb?.({ok:false, erro:'Sala não encontrada. Confira o código.'});
      if(sala.status !== 'esperando') return cb?.({ok:false, erro:'Essa sala já tem dois técnicos.'});
      sala.t[2] = tecnico(nome, sala.orc);
      sala.sockets[2] = socket.id;
      sala.tokens[2] = gerarToken();
      socket.data.codigo = codigo; socket.data.slot = 2;
      socket.join(codigo);
      cancelarLimpeza(sala);
      sala.status = 'leilao';
      prepararCarta(sala);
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

  socket.on('lance', (d) => {
    const sala = acheSala(socket); if(!sala) return;
    const erro = darLance(sala, socket.data.slot, d?.valor);
    if(erro) socket.emit('recusado', {msg:erro});
    transmitir(sala);
  });

  socket.on('passar', () => {
    const sala = acheSala(socket); if(!sala) return;
    const erro = passar(sala, socket.data.slot);
    if(erro) socket.emit('recusado', {msg:erro});
    transmitir(sala);
  });

  socket.on('escalar', (d) => {
    const sala = acheSala(socket); if(!sala) return;
    if(sala.status !== 'leilao' || sala.fase !== 'escalar' || !sala.pend) return;
    if(sala.pend.slot !== socket.data.slot) return;
    const op = sala.pend.ops.find(o => o.pos === d?.pos);
    if(!op) return;
    finalizar(sala, op);
    transmitir(sala);
  });

  socket.on('estilo', (d) => {
    const sala = acheSala(socket); if(!sala) return;
    if(sala.status !== 'tatica') return;
    if(!ESTILOS[d?.estilo]) return;
    sala.t[socket.data.slot].estilo = d.estilo;
    if(sala.t[1].estilo && sala.t[2].estilo) jogarPartida(sala);
    else transmitir(sala);
  });

  socket.on('disconnect', () => {
    const sala = salas.get(socket.data.codigo);
    if(!sala) return;
    const slot = socket.data.slot;
    if(sala.sockets[slot] !== socket.id) return;
    sala.sockets[slot] = null;
    if(sala.t[slot]) sala.t[slot].online = false;
    transmitir(sala);
    if(!sala.sockets[1] && !sala.sockets[2]) agendarLimpeza(sala, TEMPO_ORFA);
  });
});

/* ===========================================================================
   SUBIR
   =========================================================================== */
function ipLocal(){
  for(const lista of Object.values(os.networkInterfaces()))
    for(const i of lista || []) if(i.family === 'IPv4' && !i.internal) return i.address;
  return 'localhost';
}

if(require.main === module){
  servidor.listen(PORTA, '0.0.0.0', () => {
    console.log('');
    console.log('  LEILÃO DE FUTEBOL');
    console.log('  ---------------------------------------');
    console.log(`  Local   http://localhost:${PORTA}`);
    console.log(`  Rede    http://${ipLocal()}:${PORTA}`);
    console.log(`  ${Object.keys(ELENCO).length} posições, 150 jogadores carregados`);
    console.log('');
  });
}

module.exports = {montarBaralho, criarSala, darLance, passar, finalizar, prepararCarta,
                  jogarPartida, opcoes, salas, POS, ELENCO, completo, media, ESTILOS};
