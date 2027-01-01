// Emit the SDK's actual declarations, then follow the public export graph.
// Never load provider code or include declarations just because they exist in src/.
import {
  globSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { format } from "prettier";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const output = join(root, "docs/content/docs/api");
const packages = globSync("packages/**/package.json", {
  cwd: root,
  exclude: ["**/node_modules/**", "**/dist/**"],
})
  .flatMap((path) => {
    const file = join(root, path);
    const pkg = JSON.parse(readFileSync(file, "utf8"));
    const entries =
      typeof pkg.exports === "string" ? { ".": pkg.exports } : pkg.exports;
    const descriptions = {
      ".": pkg.description,
      "./browser":
        "Render a remote pointer and interrupt automation when the user takes control.",
      "./server":
        "Run the agent loop and deliver validated gestures to a desktop.",
    };
    return Object.entries(entries).map(([key, entry]) => {
      const name = pkg.name + key.slice(1);
      const description = descriptions[key];
      if (!description || typeof entry !== "string")
        throw Error(`Check description and exports in ${path}`);
      return {
        name,
        description,
        entry: resolve(dirname(file), entry),
        slug: name === "remote-cua" ? "core" : name.split("/").at(-1),
      };
    });
  })
  .sort((a, b) => a.slug.localeCompare(b.slug, "en"));
const config = ts.readConfigFile(join(root, "tsconfig.json"), (path) =>
  ts.sys.readFile(path),
);
const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const program = ts.createProgram(
  packages.map((p) => p.entry),
  {
    ...options,
    noEmit: false,
    declaration: true,
    emitDeclarationOnly: true,
    noEmitOnError: true,
    outDir: join(root, "docs/.source/types"),
  },
);
const checker = program.getTypeChecker();
const declarations = new Map();
const result = program.emit(undefined, (path, text, _, __, files) => {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const members = new Map();
  for (const statement of file.statements) {
    const name = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations[0].name.getText()
      : statement.name?.getText();
    if (!name) continue;
    const signature = statement
      .getText()
      .replace(/^\s*(?:#private;|private .*;)$/gm, "");
    members.set(name, [...(members.get(name) ?? []), signature]);
  }
  declarations.set(files[0].fileName, members);
});
if (result.emitSkipped)
  throw Error(
    ts.formatDiagnostics(result.diagnostics, ts.createCompilerHost(options)),
  );

function frontmatter(title, description) {
  return `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(description)}\n---\n\n`;
}
const pages = new Map();
let index = frontmatter(
  "SDK API",
  "Browse the public exports of every SDK package. Select a symbol to see its TypeScript signature and source.",
);
let count = 0;
for (const { entry, name, slug, description } of packages) {
  const module = checker.getSymbolAtLocation(program.getSourceFile(entry));
  const entries = [];
  for (const item of checker.getExportsOfModule(module)) {
    const symbol =
      item.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(item) : item;
    const node = symbol.declarations[0];
    const file = node.getSourceFile();
    const doc = ts
      .displayPartsToString(symbol.getDocumentationComment(checker))
      .trim();
    const signatures = declarations.get(file.fileName)?.get(symbol.name);
    if (!doc || !signatures)
      throw Error(`Missing JSDoc or declaration for ${name} → ${item.name}`);
    const code = await format(signatures.join("\n"), {
      parser: "typescript",
      printWidth: 68,
      semi: false,
    });
    const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const url = `https://github.com/Melbourneandrew/remote-cua/blob/main/${relative(root, file.fileName)}#L${line}`;
    const rank =
      ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ? 0 : 1;
    entries.push({
      rank,
      label: item.name,
      body: `## ${item.name}\n\n${doc}\n\n\`\`\`ts\n${code}\`\`\`\n\n[View source ↗](${url})\n`,
    });
  }
  if (!entries.length || pages.has(slug))
    throw Error(`Empty or duplicate API page for ${name}`);
  entries.sort(
    (a, b) => a.rank - b.rank || a.label.localeCompare(b.label, "en"),
  );
  count += entries.length;
  const links = entries.map(
    ({ label }) => `[\`${label}\`](/api/${slug}/#${label.toLowerCase()})`,
  );
  index += `## ${name}\n\n${description}\n\n${links.join(" ")}\n\n[Browse API →](/api/${slug}/)\n\n`;
  pages.set(
    slug,
    frontmatter(name, description) + entries.map((e) => e.body).join("\n"),
  );
}
if (!count) throw Error("No SDK exports found");
pages.set("index", index);
mkdirSync(output, { recursive: true });
for (const file of globSync("*.mdx", { cwd: output })) {
  if (!pages.has(file.slice(0, -4))) unlinkSync(join(output, file));
}
for (const [slug, body] of pages)
  writeFileSync(join(output, slug + ".mdx"), body);
console.log(
  `Documented ${count} public exports across ${packages.length} entry points.`,
);
