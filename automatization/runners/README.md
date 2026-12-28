# Adaptadores de runners

Cada adaptador traduce el mismo toolkit al espacio de nombres de su herramienta. Lo que declara su
`manifest.json`:

| Campo | Qué resuelve |
|---|---|
| `command` | el ejecutable con el que se comprueba que la herramienta esté disponible |
| `config` | de qué archivo sale el wiring de hooks y en qué ruta del proyecto se instala |
| `instructions` | qué archivo de contexto se copia, si la herramienta lee uno propio |
| `artifacts` | los recorridos y cualquier archivo que el adaptador aporte |
| `capabilities` | qué ejecuta de verdad —`nativeHooks`, `nativeWorkflows`, `nativeSkills`, `checkpointing`, `projectInstructions`— y qué queda como protocolo manual |
| `roleSkills` | dónde se instala el catálogo de cargos, cuando la herramienta tiene skills |
| `addDir` | el flag con el que una sesión abierta en otra carpeta suma la de instalación y carga lo instalado |
| `strayCopy` | dónde quedaría una copia del plugin fuera del proyecto, que `doctor` señala, y cómo se quita |
| `sandbox` | en qué archivo se escribe el bloque que le abre el `.git` al sandbox, para poder commitear (Codex) |
| `hookTrust` | dónde guarda la herramienta la confianza en los hooks y cómo se da, para que `doctor` lo diga (Codex) |
| `subfolderConfig` | el archivo local donde van también los guards, cuando una sesión abierta en la raíz git no lee el de la instalación (Claude) |
| `startup` | qué variable delata una sesión ya abierta y qué carpeta lee sólo al arrancar: `install` avisa que hace falta otra (Claude) |
| `roleSkillsCopy` | que el catálogo se copia entero en vez de dejar punteros (Gemini) |
| `retiredRoleSkills` | carpetas donde versiones anteriores dejaban los cargos, que `install` limpia (Gemini) |
| `toolsMeasuredWith` | con qué versión se midieron los nombres de sus herramientas; con otra, `doctor` avisa (Antigravity) |
| `commands` | los nombres de los recorridos y con qué prefijo se los invoca acá |

Lo que un adaptador **no** declara es qué acciones requieren confirmación humana: eso no varía por
runner. Lo fijan los guards de `automatization/hooks/` y las reglas de `planning/rules/system/`, iguales
para los cuatro.

```text
runners/<nombre>/
├── README.md
├── manifest.json
├── settings.json | hooks.json      configuración del runner, según lo que lea cada uno
├── archivo de instrucciones        CLAUDE.md, GEMINI.md, AGENTS.md (si aplica)
└── artefactos propios              comandos, skills, reglas, puentes (si aplica)
```

Adaptadores incluidos: `claude`, `codex`, `antigravity` y `gemini`. Cuándo conviene Antigravity y cuándo Gemini lo
dice `template/automatization/README.md`, que es el que lee la instancia.

Se instalan explícitamente —crear el proyecto no toca la configuración activa del usuario— y se
comprueban sin autenticar:

```bash
node tools/ops.js automation install . <runner>
node tools/ops.js automation doctor . <runner>
```

`doctor` verifica configuración, instrucciones, artefactos, cargos y disponibilidad del CLI.
