// Rotas do chatbot (RF010 a RF012): conversar, aplicar uma mudança e desfazer.
// Só mexe na cápsula a dona (se ela está salva) ou quem gerou (anônima, mesma rede, até 24 h).
// Os outros recebem 404 (RNF006)
import { Router } from "express";
import { limiteChat, limiteAjustes } from "../middlewares/limites.js";
import { validar, validarIdCapsula, CAPSULA_NAO_ENCONTRADA } from "../middlewares/validar.js";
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
import { interpretarComIA, interpretarSemIA, resolverPedido, sanitizarPedido, validarAjuste } from "../chat.js";

const TEXTO_APLICADO = {
  trocar: "Pronto, troquei.",
  voltar: "Pronto, a peça voltou para a cápsula.",
  adicionar: "Pronto, adicionei aos complementos.",
  remover: "Pronto, tirei dos complementos."
};

export function rotasChat(catalogo) {
  const rotas = Router();

  // carrega a cápsula se a pessoa pode mexer nela, senão 404
  async function carregar(req, res, next) {
    const capsula = await buscarParaAjuste(req.params.id, { usuarioId: req.usuario?.id ?? null, ipHash: hashIp(req.ip) });
    if (!capsula) return res.status(404).json(CAPSULA_NAO_ENCONTRADA);
    req.capsula = capsula;
    next();
  }

  // responde e marca as peças oferecidas como vistas (para não aparecerem de novo)
  async function responder(req, res, { resposta, vistas }, extra = {}) {
    try {
      await marcarVistas(req.capsula.id, vistas, req.capsula.pecasVistas);
    } catch (erro) {
      console.error("[banco] não foi possível marcar as peças vistas:", erro.message);
    }
    res.json({ ...resposta, ...extra });
  }

  // mensagem da pessoa: a IA interpreta (ou as palavras-chave, se a IA falhar) e o motor escolhe
  // as peças. Nada muda na cápsula até a pessoa confirmar
  rotas.post("/capsulas/:id/chat", limiteChat, validarIdCapsula, validar(esquemas.mensagemChat), carregar, async (req, res) => {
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

  // "Outra opção", peça escolhida na grade e confirmações: o front devolve o pedido que recebeu.
  // Não chama a IA, então responde na hora
  rotas.post("/capsulas/:id/chat/continuar", limiteAjustes, validarIdCapsula, validar(esquemas.continuarChat), carregar, async (req, res) => {
    const pedido = sanitizarPedido(req.dados.pedido, req.capsula);
    if (pedido.intencao === "conversa") return res.status(400).json({ erro: "Pedido inválido." });
    await responder(req, res, resolverPedido({ capsula: req.capsula, catalogo, pedido }));
  });

  // aplica o que a pessoa confirmou, conferindo tudo de novo (validarAjuste)
  rotas.post("/capsulas/:id/ajustes", limiteAjustes, validarIdCapsula, validar(esquemas.ajuste), carregar, async (req, res) => {
    const { acao, trocas: trocasPedidas, pedido, liberarGenero } = req.dados;
    let trocas;
    try {
      trocas = validarAjuste({ capsula: req.capsula, catalogo, acao, trocasPedidas, liberarGenero });
    } catch (erro) {
      return res.status(409).json({ erro: erro.message });
    }
    try {
      await aplicarAjuste(req.capsula.id, { acao, trocas, pedido, jaVistas: req.capsula.pecasVistas });
    } catch (erro) {
      if (erro instanceof ConflitoAjuste) {
        return res.status(409).json({ erro: "A cápsula mudou enquanto isso (outra aba aberta?). Atualize a página e tente de novo." });
      }
      throw erro;
    }
    res.json({ ok: true, texto: TEXTO_APLICADO[acao], entraram: trocas.map((t) => t.entrou).filter(Boolean), ...(await estadoDaCapsula(req.capsula.id)) });
  });

  // desfaz o último ajuste (chamando de novo, volta mais um)
  rotas.post("/capsulas/:id/ajustes/desfazer", limiteAjustes, validarIdCapsula, carregar, async (req, res) => {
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

  return rotas;
}
