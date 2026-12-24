'use strict'

// Caso 768: `ops work` le pasa al runner `/autobuild --role <rol>`, y Gemini nombra un comando de
// `.gemini/commands/cauce/` como `/cauce:autobuild`. La instalación pone además el mismo recorrido sin el prefijo.

const { installedProject } = require('../support/environment')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('en Gemini se instala /autobuild sin el prefijo, se desinstala, y uno propio no se pisa', () => {
  const { workspace, target, runCli } = installedProject('cauce-gemini-autobuild-')
  const commands = path.join(workspace, '.gemini', 'commands')
  const alias = path.join(commands, 'autobuild.toml')
  const install = runCli(['automation', 'install', target, 'gemini'])
  assert.equal(install.status, 0, install.stderr)
  assert.equal(fs.readFileSync(alias, 'utf8'), fs.readFileSync(path.join(commands, 'cauce', 'autobuild.toml'), 'utf8'))
  const doctor = runCli(['automation', 'doctor', target, 'gemini'])
  assert.equal(doctor.status, 0, doctor.stdout + doctor.stderr)
  const onboard = path.join(commands, 'cauce', 'onboard.toml')
  const original = fs.readFileSync(onboard, 'utf8')
  fs.appendFileSync(onboard, '# cambio\n')
  const edited = runCli(['automation', 'doctor', target, 'gemini'])
  assert.match(edited.stdout + edited.stderr, /onboard\.toml: lo editaste y es del toolkit/, 'uno de Cauce editado')
  fs.writeFileSync(onboard, original)
  assert.equal(runCli(['automation', 'uninstall', target, 'gemini']).status, 0)
  assert.equal(fs.existsSync(alias), false, 'la desinstalación se lo lleva')
  fs.mkdirSync(commands, { recursive: true })
  fs.writeFileSync(alias, 'prompt = "el del proyecto"\n')
  const again = runCli(['automation', 'install', target, 'gemini'])
  assert.notEqual(again.status, 0)
  assert.match(again.stderr, /del proyecto ocupan un destino de Cauce:\n- \.gemini\/commands\/autobuild\.toml/)
  assert.doesNotMatch(again.stderr, /fueron editados/, 'nunca fue de Cauce')
  const warned = runCli(['automation', 'doctor', target, 'gemini'])
  assert.match(warned.stdout + warned.stderr, /autobuild\.toml: es del proyecto y ocupa un destino de Cauce/)
  assert.equal(fs.readFileSync(alias, 'utf8'), 'prompt = "el del proyecto"\n', 'el propio queda como estaba')
})

test('con un archivo de Cauce editado y uno del proyecto, el freno nombra cada uno con su salida', () => {
  const { occupiedError } = require('../../engine/automation/occupied')
  const at = (target) => ({ item: { target } })
  const { message } = occupiedError([at('a.toml'), at('b.toml')], (target) => target === 'a.toml')
  assert.match(message, /1 archivo\(s\) que mantiene Cauce fueron editados y se perderían:\n- a\.toml/)
  assert.match(message, /1 archivo\(s\) del proyecto ocupan un destino de Cauce:\n- b\.toml/)
})
