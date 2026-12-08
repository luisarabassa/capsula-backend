// Rotas das cápsulas: gerar (sem login); salvar, listar, ver, renomear, excluir e
// compartilhar (com login); ver uma cápsula compartilhada pelo link (sem login)
import { Router } from "express";
import { waitUntil } from "@vercel/functions";
import { limiteGeracaoHora, limiteGeracaoDia, limiteCompartilhada, limiteRecente } from "../middlewares/limites.js";
import { exigirLogin } from "../middlewares/sessao.js";
import { validar, validarIdCapsula, CAPSULA_NAO_ENCONTRADA } from "../middlewares/validar.js";
import * as esquemas from "./esquemas.js";
import {
  salvarGeracao,
  salvarNaConta,
  listarDoUsuario,
  buscarDoUsuario,
  renomearDoUsuario,
  excluirDoUsuario,
  compartilharDoUsuario,
  pararDeCompartilharDoUsuario,
  buscarCompartilhada,
  buscarRecente,
  definirCompartilharComplementosDoUsuario,
  LIMITE_CAPSULAS_SALVAS
} from "../db/capsulas.js";
import { montarPrompt, obterEscolhaDaIA, explicacaoFallback } from "../ia.js";
import { montarCapsula } from "../capsula.js";
import { definirFaixaEtaria } from "../db/usuarios.js";
import { hashIp } from "../db/cripto.js";

const LINK_INDISPONIVEL = { erro: "Este link não está mais disponível." };

// recebe o catálogo carregado do banco quando o servidor sobe
export function rotasCapsulas(catalogo) {
  const rotas = Router();

  // validar vem antes do limite: um pedido inválido não ocupa vaga de geração
  rotas.post("/capsula/gerar", validar(esquemas.gerarCapsula), limiteGeracaoHora, limiteGeracaoDia, async (req, res) => {
    const inicio = Date.now();
    const { genero, faixaEtaria, estilos, contextos, paleta, consumo } = req.dados;

    const perfil = { genero, faixaEtaria, estilos, contextos, paleta };
    const prompt = montarPrompt({ ...perfil, faixaEtaria, consumo });

    let idsDaIA = [];
    let explicacao;
    let uso = null;
    let modeloIA = null;
    let fallback = false;

    try {
      const escolha = await obterEscolhaDaIA(prompt);
      idsDaIA = escolha.ids;
      explicacao = escolha.explicacao;
      uso = escolha.uso;
      modeloIA = escolha.modelo;
    } catch (erroIA) {
      // a IA falhou nas tentativas: monta a cápsula só pelas regras (afinidade, variedade
      // e cores), assim o usuário nunca fica sem resultado (RNF011)
      console.error("[IA] indisponível, usando seleção por regras:", erroIA.message);
      fallback = true;
      explicacao = explicacaoFallback(perfil);
    }

    // a escolha da IA ganha um bônus, mas a cápsula final sempre passa pelas regras
    // de composição, variedade e harmonia de cores (capsula.js)
    const itens = montarCapsula(catalogo, idsDaIA, perfil);
    explicacao = explicacao || explicacaoFallback(perfil);

    // grava a geração (anônima). Se o banco falhar, a pessoa recebe a cápsula mesmo assim,
    // só não vai conseguir salvá-la depois (id nulo)
    let id = null;
    try {
      id = await salvarGeracao({
        ipHash: hashIp(req.ip),
        faixaEtaria,
        perfil,
        consumo,
        explicacao,
        fallback,
        modeloIA,
        duracaoMs: Date.now() - inicio,
        tokensUsados: uso?.total_tokens ?? null,
        itens
      });
    } catch (erroBanco) {
      console.error("[banco] não foi possível gravar a geração:", erroBanco.message);
    }

    // quem está logado já fica com a faixa salva no perfil para a próxima vez
    if (req.usuario && req.usuario.faixaEtaria !== faixaEtaria) {
      waitUntil(
        definirFaixaEtaria(req.usuario.id, faixaEtaria)
          .catch((erro) => console.error("[banco] não foi possível atualizar a faixa etária:", erro.message))
      );
    }

    res.json({ id, itens, explicacao, fallback });
  });

  // abre de novo a última cápsula gerada e não salva (ex.: depois de atingir o limite de gerações),
  // para salvar ou ajustar com a estilista. Só quem gerou (id guardado no navegador + mesma rede,
  // até 24 h); para os outros, 404 como uma cápsula que não existe.
  rotas.get("/capsulas/:id/recente", limiteRecente, validarIdCapsula, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const capsula = await buscarRecente(req.params.id, hashIp(req.ip));
    if (!capsula) return res.status(404).json({ erro: "Esta cápsula não está mais disponível. Ela fica guardada por 24 h depois de gerada." });
    res.json(capsula);
  });

  // liga a cápsula anônima (recém-gerada) à conta de quem está logado.
  // Vale só para cápsulas geradas há menos de 24 h, ainda não salvas e na mesma rede de quem gerou
  // (o mesmo critério do chatbot): saber o id de uma cápsula alheia não basta para ficar com ela.
  rotas.post("/capsulas/:id/salvar", exigirLogin, validarIdCapsula, validar(esquemas.salvarCapsula), async (req, res) => {
    const resultado = await salvarNaConta(req.params.id, req.usuario.id, req.dados.nome, hashIp(req.ip));
    if (resultado === "nao-encontrada") {
      return res.status(404).json({ erro: "Esta cápsula não pode mais ser salva. Gere uma nova e salve logo em seguida." });
    }
    if (resultado === "limite") {
      return res.status(409).json({
        erro: `Você já tem ${LIMITE_CAPSULAS_SALVAS} cápsulas salvas, o máximo por conta. Exclua alguma em Minhas cápsulas para salvar esta.`
      });
    }
    res.json({ ok: true, id: req.params.id, jaEstavaSalva: resultado === "ja-salva" });
  });

  // "Minhas cápsulas" (RF008). Todas as rotas abaixo só enxergam as cápsulas de quem
  // está logado: a de outra pessoa responde 404, sem revelar que existe (RNF006)
  rotas.get("/capsulas", exigirLogin, async (req, res) => {
    const capsulas = await listarDoUsuario(req.usuario.id);
    res.json({ capsulas });
  });

  rotas.get("/capsulas/:id", exigirLogin, validarIdCapsula, async (req, res) => {
    const capsula = await buscarDoUsuario(req.params.id, req.usuario.id);
    if (!capsula) return res.status(404).json(CAPSULA_NAO_ENCONTRADA);
    res.json(capsula);
  });

  rotas.patch("/capsulas/:id", exigirLogin, validarIdCapsula, validar(esquemas.renomearCapsula), async (req, res) => {
    const ok = await renomearDoUsuario(req.params.id, req.usuario.id, req.dados.nome);
    if (!ok) return res.status(404).json(CAPSULA_NAO_ENCONTRADA);
    res.json({ ok: true, nome: req.dados.nome });
  });

  rotas.delete("/capsulas/:id", exigirLogin, validarIdCapsula, async (req, res) => {
    const ok = await excluirDoUsuario(req.params.id, req.usuario.id);
    if (!ok) return res.status(404).json(CAPSULA_NAO_ENCONTRADA);
    res.json({ ok: true });
  });

  // compartilhar por link (RF013): cria o token (ou devolve o que já existe)
  rotas.post("/capsulas/:id/compartilhar", exigirLogin, validarIdCapsula, async (req, res) => {
    const shareToken = await compartilharDoUsuario(req.params.id, req.usuario.id);
    if (!shareToken) return res.status(404).json(CAPSULA_NAO_ENCONTRADA);
    res.json({ shareToken });
  });

  // parar de compartilhar: apaga o token e o link deixa de funcionar na hora
  rotas.delete("/capsulas/:id/compartilhar", exigirLogin, validarIdCapsula, async (req, res) => {
    const ok = await pararDeCompartilharDoUsuario(req.params.id, req.usuario.id);
    if (!ok) return res.status(404).json(CAPSULA_NAO_ENCONTRADA);
    res.json({ ok: true });
  });

  // o link compartilhado mostra (ou não) os complementos
  rotas.patch("/capsulas/:id/compartilhamento", exigirLogin, validarIdCapsula, validar(esquemas.compartilharComplementos), async (req, res) => {
    const ok = await definirCompartilharComplementosDoUsuario(req.params.id, req.usuario.id, req.dados.complementos);
    if (!ok) return res.status(404).json(CAPSULA_NAO_ENCONTRADA);
    res.json({ ok: true, compartilharComplementos: req.dados.complementos });
  });

  // página pública do link: qualquer pessoa, sem login, só leitura (RNF006: nada da dona e
  // nenhuma resposta do questionário). Token inválido, apagado ou que nunca existiu: mesmo 404.
  rotas.get("/compartilhadas/:token", limiteCompartilhada, async (req, res) => {
    // sem cache: quando a dona para de compartilhar, ninguém pode continuar vendo uma cópia guardada
    res.set("Cache-Control", "no-store");
    if (!esquemas.tokenCompartilhamento.safeParse(req.params.token).success) {
      return res.status(404).json(LINK_INDISPONIVEL);
    }
    const capsula = await buscarCompartilhada(req.params.token);
    if (!capsula) return res.status(404).json(LINK_INDISPONIVEL);
    res.json(capsula);
  });

  return rotas;
}
