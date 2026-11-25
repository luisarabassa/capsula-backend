// Rotas do chatbot de ajuste da cápsula (RF010 a RF012):
// conversar, aplicar uma mudança, desfazer e escolher se o link mostra os complementos.
// Quem pode mexer: a dona da cápsula salva ou, na cápsula recém-gerada (anônima), quem a
// gerou (mesmo IP, até 24 h). Os outros recebem 404 (RNF006).
import { Router } from "express";
import { limiteChat, limiteAjustes } from "../middlewares/limites.js";
import { exigirLogin } from "../middlewares/sessao.js";
import { validar } from "../middlewares/validar.js";
import { hashIp } from "../db/cripto.js";
import * as esquemas from "./esquemas.js";
import {
  buscarParaAjuste,
  estadoDaCapsula,
  marcarVistas,
  aplicarAjuste,
  desfazerUltimo,
  ConflitoAjuste
} from "../db/ajustes.js";
import { definirCompartilharComplementosDoUsuario } from "../db/capsulas.js";
import { interpretarComIA, interpretarSemIA, resolverPedido, sanitizarPedido, validarAjuste } from "../chat.js";

const NAO_ENCONTRADA = { erro: "Cápsula não encontrada." };

const TEXTO_APLICADO = {
  trocar: "Pronto, troquei.",
  voltar: "Pronto, a peça voltou para a cápsula.",
  adicionar: "Pronto, adicionei aos complementos.",
  remover: "Pronto, tirei dos complementos."
};

export function rotasChat(catalogo) {
  const rotas = Router();

  // carrega a cápsula se a pessoa pode mexer nela; senão, 404
  async function carregar(req, res, next) {
    if (!esquemas.idCapsula.safeParse(req.params.id).success) return res.status(404).json(NAO_ENCONTRADA);
    const capsula = await buscarParaAjuste(req.params.id, { usuarioId: req.usuario?.id ?? null, ipHash: hashIp(req.ip) });
    if (!capsula) return res.status(404).json(NAO_ENCONTRADA);
    req.capsula = capsula;
    next();
  }

  // responde e guarda como vistas as peças oferecidas agora (não voltam a ser oferecidas sozinhas)
  async function responder(req, res, { resposta, vistas }, extra = {}) {
    try {
      await marcarVistas(req.capsula.id, vistas);
    } catch (erro) {
      console.error("[banco] não foi possível marcar as peças vistas:", erro.message);
    }
    res.json({ ...resposta, ...extra });
  }

  // uma mensagem da pessoa: a IA interpreta (ou o interpretador por palavras-chave, se a IA
  // falhar) e o motor escolhe as peças. Nada muda na cápsula até a pessoa confirmar.
  rotas.post("/capsulas/:id/chat", limiteChat, validar(esquemas.mensagemChat), carregar, async (req, res) => {
    const { mensagem, historico } = req.dados;
    let pedido;
    let resposta = "";
    let fallback = false;
    try {
      ({ pedido, resposta } = await interpretarComIA(req.capsula, mensagem, historico, catalogo));
    } catch (erroIA) {
      console.error("[IA chat] indisponível, usando palavras-chave:", erroIA.message);
      fallback = true;
      pedido = interpretarSemIA(mensagem, req.capsula);
      if (pedido.intencao === "conversa") {
        return res.json({
          tipo: "mensagem",
          texto: "Não consegui entender direito. Você pode me dizer qual peça quer trocar, adicionar ou tirar? Por exemplo: \"troca o vestido por um em tons pastéis\" ou \"adiciona um cinto marrom\".",
          sugestoes: ["Trocar uma peça", "Adicionar um complemento"],
          fallback
        });
      }
    }
    await responder(req, res, resolverPedido({ capsula: req.capsula, catalogo, pedido, resposta }), { fallback });
  });

  // "Outra opção", a peça escolhida na grade e as confirmações ("Sim, quero ver"):
  // o front devolve o pedido que recebeu (com o alvo, se a pessoa tocou numa peça).
  // Não chama a IA, então responde na hora.
  rotas.post("/capsulas/:id/chat/continuar", limiteAjustes, validar(esquemas.continuarChat), carregar, async (req, res) => {
    const pedido = sanitizarPedido(req.dados.pedido, req.capsula);
    if (pedido.intencao === "conversa") return res.status(400).json({ erro: "Pedido inválido." });
    await responder(req, res, resolverPedido({ capsula: req.capsula, catalogo, pedido }));
  });

  // aplica a proposta que a pessoa confirmou. Tudo é conferido de novo aqui (validarAjuste).
  rotas.post("/capsulas/:id/ajustes", limiteAjustes, validar(esquemas.ajuste), carregar, async (req, res) => {
    const { acao, trocas: trocasPedidas, pedido, liberarGenero } = req.dados;
    let trocas;
    try {
      trocas = validarAjuste({ capsula: req.capsula, catalogo, acao, trocasPedidas, liberarGenero });
    } catch (erro) {
      return res.status(409).json({ erro: erro.message });
    }
    try {
      await aplicarAjuste(req.capsula.id, { acao, trocas, pedido });
    } catch (erro) {
      if (erro instanceof ConflitoAjuste) {
        return res.status(409).json({ erro: "A cápsula mudou enquanto isso (outra aba aberta?). Atualize a página e tente de novo." });
      }
      throw erro;
    }
    res.json({ ok: true, texto: TEXTO_APLICADO[acao], entraram: trocas.map((t) => t.entrou).filter(Boolean), ...(await estadoDaCapsula(req.capsula.id)) });
  });

  // desfaz o último ajuste (pode ser chamado de novo para voltar mais um)
  rotas.post("/capsulas/:id/ajustes/desfazer", limiteAjustes, carregar, async (req, res) => {
    let desfeito;
    try {
      desfeito = await desfazerUltimo(req.capsula.id);
    } catch (erro) {
      if (erro instanceof ConflitoAjuste) {
        return res.status(409).json({ erro: "Não consegui desfazer porque a cápsula mudou. Atualize a página." });
      }
      throw erro;
    }
    if (!desfeito) return res.status(409).json({ erro: "Não há mudança para desfazer." });
    res.json({
      ok: true,
      texto: "Desfeito.",
      entraram: desfeito.trocas.map((t) => t.saiu).filter(Boolean),
      ...(await estadoDaCapsula(req.capsula.id))
    });
  });

  // o link compartilhado mostra (ou não) os complementos
  rotas.patch("/capsulas/:id/compartilhamento", exigirLogin, validar(esquemas.compartilharComplementos), async (req, res) => {
    if (!esquemas.idCapsula.safeParse(req.params.id).success) return res.status(404).json(NAO_ENCONTRADA);
    const ok = await definirCompartilharComplementosDoUsuario(req.params.id, req.usuario.id, req.dados.complementos);
    if (!ok) return res.status(404).json(NAO_ENCONTRADA);
    res.json({ ok: true, compartilharComplementos: req.dados.complementos });
  });

  return rotas;
}
