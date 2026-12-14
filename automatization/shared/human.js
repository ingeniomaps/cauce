// Dónde y cómo registra un recorrido una acción humana: un archivo por cada una (caso 351). El porqué está
// junto al lector, en `engine/planning/human-actions.js`; acá va lo que se le dicta a quien la escribe, para
// que no tenga que abrir ningún archivo para saber la forma.
const humanWhere = (planning) => `${planning}/human/`
// `status: pendiente` va escrito entero: con una tabla el vocabulario estaba en el encabezado, y un campo
// sin él invita a inventar uno. Y un bloqueo anterior de la misma tarea, ya resuelto, no se pisa: es el
// registro de lo que se decidió.
//
// En modo de tareas (`shared`), `planning` es la carpeta de la persona en el árbol, `<árbol>/people/<clave>`, y una
// acción para otra persona no puede ir ahí: nadie más la lee (caso 611; plan de equipos grandes, secciones 5 y 8). Ni
// en el `human/` de un equipo de quien la escribe, si quien la recibe no está en él (caso 713).
const humanForm = (planning, shared = false) => `Cada fila va en su propio archivo en ${humanWhere(planning)}, `
  + 'terminado en .md, con un frontmatter de tres campos, uno por renglón —"task:" con lo que el bloqueo detiene, '
  + '"status: pendiente" y "origin:" con la fase o el recorrido que la registra— y, como cuerpo, la acción concreta '
  + 'con su condición de desbloqueo. El nombre del archivo es corto, en minúsculas y con guiones; si ya existe uno '
  + `con ese nombre no lo toques: al nuevo agregale -2. No edites HUMAN_ACTIONS.md.${shared ? forOthers(planning) : ''}`
const forOthers = (planning) => {
  const [, tree, key] = planning.match(/^(.*)\/people\/([^/]+)\/?$/) || [null, '<árbol>', '<tu clave>']
  return ' Si la acción la tiene que hacer otra persona o un rol, no va ahí: va en '
    + `${tree}/teams/<un equipo de quien la recibe>/human/ —cada persona lee sólo los de sus equipos— o en `
    + `${tree}/global/human/, con el nombre empezando por tu clave y un punto (${key}.<nombre>.md), y suma "for:" `
    + 'con la clave de esa persona o el nombre del rol, como los dice el registro de personas. Agregá "urgent: true" '
    + 'sólo si la acción bloquea a esa persona y no puede esperar al cierre del día: sale en el momento y '
    + 'cuenta como un commit más del día; si no, no lo escribas.'
}
