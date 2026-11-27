'use strict'

// Dónde guarda Claude Code lo suyo —transcripciones, planes, el `CLAUDE.md` y las reglas del usuario—: en
// `CLAUDE_CONFIG_DIR` si está, y si no en `~/.claude` (caso 572). Es lo que hace el binario 2.1.332, leído el
// 2026-11-26: `rt=(_Re()??join(homedir(),".claude"))`, con `_Re()` devolviendo la variable. Se calcula en cada
// llamada porque una prueba la cambia a mitad de proceso. Una variable vacía cuenta como ausente: con `??` el binario
// la tomaría tal cual, y sus rutas quedarían relativas a donde corra, un borde que no vale imitar.
const os = require('node:os')
const path = require('node:path')

const claudeHome = (home = os.homedir()) => process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude')

module.exports = { claudeHome }
