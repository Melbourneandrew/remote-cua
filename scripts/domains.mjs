import ts from "typescript";
import { readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

// Runtime imports must stay within the package or use declared dependencies.
function checkBoundary(path, file) {
  const root = path.split("/src/")[0];
  if (root === path) return;
  const manifest = JSON.parse(readFileSync(root + "/package.json", "utf8"));
  const deps = Object.keys(manifest.dependencies ?? {});
  for (const { fileName: specifier } of ts.preProcessFile(file.text, true, true)
    .importedFiles) {
    if (
      specifier.startsWith(".") &&
      resolve(dirname(path), specifier).startsWith(resolve(root) + sep)
    )
      continue;
    if (
      (manifest.name !== "remote-cua" ||
        path.startsWith("packages/core/src/server/")) &&
      deps.some((dep) => specifier === dep || specifier.startsWith(dep + "/"))
    )
      continue;
    console.error(path, "Disallowed SDK import", specifier);
    process.exitCode = 1;
  }
}

// Closed-domain surface checks. Free-form strings and wire decoders still need review.
for (const path of ts.sys.readDirectory(
  "packages",
  [".ts", ".tsx"],
  ["**/node_modules/**", "**/dist/**"],
)) {
  const file = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  function visit(n) {
    const literal = ts.isStringLiteralLike;
    if (
      (ts.isLiteralTypeNode(n) && literal(n.literal)) ||
      (ts.isCaseClause(n) && literal(n.expression)) ||
      (ts.isBinaryExpression(n) &&
        ["===", "!==", "==", "!="].includes(n.operatorToken.getText(file)) &&
        (literal(n.left) || literal(n.right)) &&
        !ts.isTypeOfExpression(n.left) &&
        !ts.isTypeOfExpression(n.right)) ||
      (ts.isPropertyAssignment(n) &&
        /^(kind|type|mode|status|reason|state)$/.test(n.name.getText(file)) &&
        literal(n.initializer))
    ) {
      console.error(
        path,
        file.getLineAndCharacterOfPosition(n.getStart()).line + 1,
        "Use a named enum member",
      );
      process.exitCode = 1;
    }
    ts.forEachChild(n, visit);
  }
  checkBoundary(path, file);
  visit(file);
}
