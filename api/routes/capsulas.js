// Rotas das cápsulas: gerar (sem login); salvar, listar, ver, renomear e excluir (com login)
import { Router } from "express";
import { limiteGeracao } from "../middlewares/limiteGeracao.js";
import { exigirLogin } from "../middlewares/sessao.js";
import { validar } from "../middlewares/validar.js";
import * as esquemas from "./esquemas.js";
import {
  salvarGeracao,
  salvarNaConta,
  listarDoUsuario,
  buscarDoUsuario,
  renomearDoUsuario,
  excluirDoUsuario,
  LIMITE_CAPSULAS_SALVAS
} from "../db/capsulas.js";
import { montarPrompt, obterEscolhaDaIA, explicacaoFallback } from "../ia.js";
import { montarCapsula } from "../capsula.js";
import { faixaValida } from "../faixas.js";
import { definirFaixaEtaria } from "../db/usuarios.js";

const NAO_ENCONTRADA = { erro: "Cápsula não encontrada." };

// id que nem é UUID não vai ao banco: responde 404 como uma cápsula que não existe
function idValido(req, res, next) {
  if (!esquemas.idCapsula.safeParse(req.params.id).success) {
    return res.status(404).json(NAO_ENCONTRADA);
  }
  next();
}

// recebe o catálogo carregado do banco quando o servidor sobe
export function rotasCapsulas(catalogo) {
  const rotas = Router();

  rotas.post("/capsula/gerar", limiteGeracao, async (req, res) => {
    const inicio = Date.now();
    const { faixaEtaria, estilos, contextos, paleta, consumo = [] } = req.body ?? {};

    if (!faixaValida(faixaEtaria)) {
      return res.status(400).json({ erro: "Campo 'faixaEtaria' é obrigatório (18a24, 25a34, 35a44, 45a54, 55a64 ou 65mais)." });
    }

    if (!Array.isArray(estilos) || estilos.length === 0) {
      return res.status(400).json({ erro: "Campo 'estilos' é obrigatório e deve ser uma lista." });
    }
    if (!Array.isArray(contextos) || contextos.length === 0) {
      return res.status(400).json({ erro: "Campo 'contextos' é obrigatório e deve ser uma lista." });
    }
    if (!paleta || typeof paleta !== "string") {
      return res.status(400).json({ erro: "Campo 'paleta' é obrigatório." });
    }
    if (!Array.isArray(consumo)) {
      return res.status(400).json({ erro: "Campo 'consumo' deve ser uma lista." });
    }
    if (![...estilos, ...contextos, ...consumo].every((valor) => typeof valor === "string")) {
      return res.status(400).json({ erro: "As listas devem conter apenas textos." });
    }

    const perfil = { estilos, contextos, paleta };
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
        ipHash: req.ipHash,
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
      definirFaixaEtaria(req.usuario.id, faixaEtaria)
        .catch((erro) => console.error("[banco] não foi possível atualizar a faixa etária:", erro.message));
    }

    res.json({ id, itens, explicacao, fallback, uso });
  });

  // liga a cápsula anônima (recém-gerada) à conta de quem está logado.
  // Vale só para cápsulas geradas há menos de 24 h e ainda não salvas.
  rotas.post("/capsulas/:id/salvar", exigirLogin, idValido, validar(esquemas.salvarCapsula), async (req, res) => {
    const resultado = await salvarNaConta(req.params.id, req.usuario.id, req.dados.nome);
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

  rotas.get("/capsulas/:id", exigirLogin, idValido, async (req, res) => {
    const capsula = await buscarDoUsuario(req.params.id, req.usuario.id);
    if (!capsula) return res.status(404).json(NAO_ENCONTRADA);
    res.json(capsula);
  });

  rotas.patch("/capsulas/:id", exigirLogin, idValido, validar(esquemas.renomearCapsula), async (req, res) => {
    const ok = await renomearDoUsuario(req.params.id, req.usuario.id, req.dados.nome);
    if (!ok) return res.status(404).json(NAO_ENCONTRADA);
    res.json({ ok: true, nome: req.dados.nome });
  });

  rotas.delete("/capsulas/:id", exigirLogin, idValido, async (req, res) => {
    const ok = await excluirDoUsuario(req.params.id, req.usuario.id);
    if (!ok) return res.status(404).json(NAO_ENCONTRADA);
    res.json({ ok: true });
  });

  return rotas;
}
