import ts from "typescript";
import { readFileSync } from "node:fs";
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
  visit(file);
}
