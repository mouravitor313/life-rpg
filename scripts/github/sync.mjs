// Cria no GitHub o que falta do plano: labels, milestones, issues e o Kanban.
// Pode rodar de novo: o que já existe não é alterado. Exige `gh` com os escopos `repo` e `project`.
//   node scripts/github/sync.mjs --check   só valida o plano, sem acessar a rede
//   node scripts/github/sync.mjs           cria o que falta
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { LABELS, PHASES, TASKS } from './tasks.mjs'

const OWNER = 'mouravitor313'
const REPO = 'life-rpg'
const PROJECT = 'LifeRPG'
const COLUMNS = [
  { name: 'Backlog', color: 'GRAY', description: 'Planejado, ainda bloqueado ou sem prioridade' },
  { name: 'A fazer', color: 'BLUE', description: 'Pode começar agora', was: 'Todo' },
  { name: 'Em andamento', color: 'YELLOW', description: 'Sendo feito', was: 'In Progress' },
  { name: 'Em revisão', color: 'PURPLE', description: 'PR aberto ou em teste no aparelho' },
  { name: 'Concluído', color: 'GREEN', description: 'Entregue e conferido', was: 'Done' },
]

const byId = new Map(TASKS.map((t) => [t.id, t]))
check()
if (process.argv.includes('--check')) {
  console.log(`Plano válido: ${TASKS.length} tarefas em ${Object.keys(PHASES).length} fases.`)
  process.exit(0)
}

function check() {
  const problems = []
  if (byId.size !== TASKS.length) problems.push('há códigos repetidos')
  for (const t of TASKS) {
    if (!PHASES[t.phase]) problems.push(`${t.id}: fase inexistente`)
    if (!LABELS[`area:${t.area}`]) problems.push(`${t.id}: área inexistente`)
    for (const d of t.docs) if (!d || !existsSync(new URL(`../../${d}`, import.meta.url))) problems.push(`${t.id}: documento ${d} não existe`)
    // A issue bloqueante precisa existir antes, para o corpo citar o número dela.
    for (const d of t.deps) if (!byId.has(d)) problems.push(`${t.id}: depende de ${d}, que não existe`)
  }
  if (problems.length > 0) throw new Error(problems.join('\n'))
}

function gh(args, input) {
  return execFileSync('gh', args, {
    encoding: 'utf8', input: input === undefined ? undefined : JSON.stringify(input), maxBuffer: 1 << 26,
  })
}
const rest = (method, path, body) =>
  JSON.parse(gh(['api', '-X', method, path, ...(body ? ['--input', '-'] : [])], body) || 'null')
const list = (path) => JSON.parse(gh(['api', '--paginate', '--slurp', path])).flat()
const graphql = (query, variables = {}) =>
  JSON.parse(gh(['api', 'graphql', '--input', '-'], { query, variables })).data
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
const repo = `repos/${OWNER}/${REPO}`

/** Quem não depende de ninguém vem antes. */
function ordered() {
  const out = []
  const visit = (t, path = []) => {
    if (out.includes(t)) return
    if (path.includes(t.id)) throw new Error(`Dependência circular: ${[...path, t.id].join(' > ')}`)
    t.deps.forEach((d) => visit(byId.get(d), [...path, t.id]))
    out.push(t)
  }
  TASKS.forEach((t) => visit(t))
  return out
}

function body(t, numbers) {
  const bullets = (items) => items.map((i) => `- ${i}`).join('\n')
  const agent = t.who === 'a'
  return [
    `## Objetivo\n${t.goal}`,
    `## Contexto\n${bullets(t.docs.map((d) => `[${d}](https://github.com/${OWNER}/${REPO}/blob/main/${d})`))}`,
    `## Escopo\n${bullets(t.scope)}`,
    `## Critérios de aceite\n${t.done.map((d) => `- [ ] ${d}`).join('\n')}`,
    agent && '## Como validar\n```sh\npnpm typecheck\npnpm test\n```\nConfira também cada critério de aceite no app afetado.',
    agent && '## Restrições\nSiga o `AGENTS.md`. Se o escopo se mostrar maior que a issue, pare e avise.',
    `## Dependências\n- Bloqueada por: ${t.deps.map((d) => `#${numbers.get(d)}`).join(', ') || 'nenhuma'}`,
  ].filter(Boolean).join('\n\n')
}

async function createIssues() {
  const labels = new Set(list(`${repo}/labels?per_page=100`).map((l) => l.name))
  for (const [name, [color, description]] of Object.entries(LABELS)) {
    if (!labels.has(name)) rest('POST', `${repo}/labels`, { name, color, description })
  }
  const milestones = new Map(list(`${repo}/milestones?state=all&per_page=100`).map((m) => [m.title, m.number]))
  for (const { title, output } of Object.values(PHASES)) {
    if (!milestones.has(title)) {
      milestones.set(title, rest('POST', `${repo}/milestones`, { title, description: `Saída: ${output}` }).number)
    }
  }
  const issues = new Map()
  for (const i of list(`${repo}/issues?state=all&per_page=100`)) {
    const id = /^\[([A-Z]\d\d)\]/.exec(i.title)?.[1]
    if (id && !i.pull_request) issues.set(id, { number: i.number, node: i.node_id })
  }
  let created = 0
  for (const t of ordered()) {
    if (issues.has(t.id)) continue
    const numbers = new Map([...issues].map(([id, i]) => [id, i.number]))
    const issue = rest('POST', `${repo}/issues`, {
      title: `[${t.id}] ${t.title}`,
      body: body(t, numbers),
      milestone: milestones.get(PHASES[t.phase].title),
      labels: [`area:${t.area}`, t.who === 'a' ? 'agent-task' : 'humano', ...(t.optional ? ['opcional'] : [])],
    })
    issues.set(t.id, { number: issue.number, node: issue.node_id })
    created++
    await pause(1000) // O GitHub limita a criação de conteúdo em sequência.
  }
  console.log(`Issues: ${created} criadas, ${issues.size - created} já existiam.`)
  return issues
}

const FIELDS = `id number url
  field(name: "Status") { ... on ProjectV2SingleSelectField { id databaseId options { id name } } }
  views(first: 20) { nodes { name layout } }`

async function createProject(issues) {
  const owner = graphql(
    `query($o: String!, $r: String!) {
      user(login: $o) { id projectsV2(first: 100) { nodes { title ${FIELDS} } } }
      repository(owner: $o, name: $r) { id }
    }`, { o: OWNER, r: REPO })
  let project = owner.user.projectsV2.nodes.find((p) => p.title === PROJECT)
  if (!project) {
    project = graphql(
      `mutation($o: ID!, $r: ID!, $t: String!) {
        createProjectV2(input: { ownerId: $o, repositoryId: $r, title: $t }) { projectV2 { ${FIELDS} } }
      }`, { o: owner.user.id, r: owner.repository.id, t: PROJECT }).createProjectV2.projectV2
  }

  let { field } = project
  if (COLUMNS.some((c) => !field.options.some((o) => o.name === c.name))) {
    // Mandar o id mantém a opção original, e com ela os cartões e as automações padrão.
    const options = COLUMNS.map(({ was, ...c }) => {
      const id = field.options.find((o) => o.name === c.name || o.name === was)?.id
      return id ? { ...c, id } : c
    })
    field = graphql(
      `mutation($f: ID!, $s: [ProjectV2SingleSelectFieldOptionInput!]) {
        updateProjectV2Field(input: { fieldId: $f, singleSelectOptions: $s }) {
          projectV2Field { ... on ProjectV2SingleSelectField { id databaseId options { id name } } }
        }
      }`, { f: field.id, s: options }).updateProjectV2Field.projectV2Field
  }

  if (!project.views.nodes.some((v) => v.layout === 'BOARD_LAYOUT')) {
    rest('POST', `users/${OWNER}/projectsV2/${project.number}/views`,
      { name: 'Kanban', layout: 'board', vertical_group_by: [field.databaseId] })
  }

  const present = new Set()
  for (let after = null; ;) {
    const { items } = graphql(
      `query($p: ID!, $a: String) { node(id: $p) { ... on ProjectV2 { items(first: 100, after: $a) {
        nodes { content { ... on Issue { id } } } pageInfo { hasNextPage endCursor } } } } }`,
      { p: project.id, a: after }).node
    items.nodes.forEach((n) => n.content?.id && present.add(n.content.id))
    if (!items.pageInfo.hasNextPage) break
    after = items.pageInfo.endCursor
  }

  const option = (name) => field.options.find((o) => o.name === name).id
  const missing = TASKS.filter((t) => !present.has(issues.get(t.id).node))
  for (const t of missing) {
    const { item } = graphql(
      'mutation($p: ID!, $c: ID!) { addProjectV2ItemById(input: { projectId: $p, contentId: $c }) { item { id } } }',
      { p: project.id, c: issues.get(t.id).node }).addProjectV2ItemById
    graphql(
      `mutation($p: ID!, $i: ID!, $f: ID!, $o: String!) {
        updateProjectV2ItemFieldValue(input: { projectId: $p, itemId: $i, fieldId: $f, value: { singleSelectOptionId: $o } }) { projectV2Item { id } }
      }`, { p: project.id, i: item.id, f: field.id, o: option(t.now ? 'A fazer' : 'Backlog') })
  }
  console.log(`Projeto: ${missing.length} cartões adicionados. ${project.url}`)
}

await createProject(await createIssues())
