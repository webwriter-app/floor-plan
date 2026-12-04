import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const root = new URL('../', import.meta.url)
const examples = ['empty','studio','apartment','office','classroom']
const routes = new Map([
  ['/', ['demo.html', 'text/html']], ['/demo.html', ['demo.html', 'text/html']],
  ['/dist/webwriter-floor-plan.js', ['dist/webwriter-floor-plan.js', 'text/javascript']],
  ...examples.map(name => ['/snippets/' + name + '.html', ['snippets/' + name + '.html', 'text/html']])
])

export function preview(port = 4178) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const path = url.pathname
    const route = routes.get(path) ?? (/^\/dist\/chunks\/[\w-]+\.js$/.test(path) ? [path.slice(1),'text/javascript'] : null)
    if (!route) { res.writeHead(404).end(); return }
    try {
      let file = await readFile(new URL(route[0],root))
      const example = url.searchParams.get('example')
      if (route[0] === 'demo.html' && examples.includes(example)) {
        const snippet = await readFile(new URL('snippets/' + example + '.html',root),'utf8')
        file = file.toString().replace('<webwriter-floor-plan contenteditable="true"></webwriter-floor-plan>',
          () => snippet.replace('<webwriter-floor-plan>', '<webwriter-floor-plan contenteditable="true">'))
      }
      res.writeHead(200, {'Content-Type':route[1]+'; charset=utf-8','Cache-Control':'no-store'}).end(file)
    } catch { res.writeHead(404).end('Run npm run build from the widget directory first.') }
  })
  return new Promise((resolve,reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = await preview(Number(process.env.PORT ?? 4178))
  console.log(`Floor plan preview at http://127.0.0.1:${server.address().port}/`)
}
