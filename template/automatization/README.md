# Automatización

Wiring local entre `planning/PROTOCOL.md` y el runner elegido. El proyecto empieza en modo manual y seguro;
ningún runner se activa solo.

- `hooks/`: los guards que se ejecutan. Acá va también el tuyo: agregalo con otro nombre y declaralo en `guards` de
  `ops.config.json`, en su evento. No lo registres además en la configuración del runner: correría dos veces.

Los guards de Cauce los registra `automation install` en la configuración de tu runner —`.claude/settings.json` y sus
equivalentes—, por grupo: una entrada corre todos los de su evento. Quitar una entrada apaga el grupo entero, así que
para acotar un guard se usa su clave o su variable, que están en `planning/OPERATING.md`. `automation list-hooks`
enumera los que existen.

Los adaptadores de runner y los workflows no se copian acá: son definiciones que el motor consume y
viajan con Cauce, igual que el catálogo de cargos y los recorridos. `automation install` los lee desde ahí.

Un workflow tuyo va en `workflows/` de la instancia, no acá. `automation install` lo instala al lado de los
de Cauce y le resuelve los mismos marcadores —`{{OPS_ROOT}}`, `{{OPS_DIR}}`, `{{INCLUDE:…}}`—; uno que se
llame como uno de Cauce no se instala. La copia instalada se regenera en cada instalación, así que se edita
la fuente, y si borrás la fuente se retira.

No copies reglas del protocolo aquí: enlázalas y mecaniza únicamente lo comprobable.

```bash
node tools/ops.js automation check .
node tools/ops.js automation install . claude
```

**Dónde aterriza**: en modo `embedded`, acá mismo. En modo `sidecar` el runner se instala en la carpeta
de la compañía —la que contiene este repo y los de producto—, porque es donde el dev abre la
herramienta y la única desde la que ve el código. El comando dice la ruta exacta al terminar.

Esa carpeta no suele ser un repositorio, así que lo que escribas ahí a mano —un skill, un subagente, un párrafo
en `CLAUDE.md`— no viaja y se pierde al reinstalar. Su fuente va en `workspace/` de la instancia, con la misma ruta
que tendrá allá: `workspace/.claude/skills/mio/SKILL.md` llega a `.claude/skills/mio/SKILL.md`. El archivo de
instrucciones del runner es la excepción: lo de `workspace/CLAUDE.md` se suma al final del que entrega Cauce, que sigue
recibiendo su texto. `install` no copia lo que se llama como algo de Cauce ni lo que caería dentro de la instancia o
de un repo de producto, y no pisa lo que ya estaba ni lo que se editó allá. Retira lo que se quedó sin fuente o sin un
runner instalado que lo use, y `doctor` avisa lo que falta, quedó atrás o se apartó. La configuración del runner queda
afuera, y donde git ya versiona esa carpeta no se copia nada: lo tuyo se versiona ahí.

Hay adaptadores para Claude, Codex, Antigravity y Gemini. Antigravity (`agy`) es la opción Google
recomendada para cuentas individuales y proyectos nuevos; Gemini se conserva para Enterprise, Google
Cloud y API keys. La instalación conserva la configuración existente, y `doctor` comprueba archivos y
disponibilidad del CLI sin autenticarse.

```bash
make install-antigravity
make doctor-antigravity
```

También existen `make install-claude`, `make install-codex` y `make install-gemini`, con sus `doctor-*`.
