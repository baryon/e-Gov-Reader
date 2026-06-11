const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const required = ["index.html", "src/app.js", "src/styles.css", "README.md", "LICENSE"];
const missing = required.filter((file) => !fs.existsSync(path.join(root, file)));

if (missing.length) {
  console.error(`不足ファイル: ${missing.join(", ")}`);
  process.exit(1);
}

const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "src/app.js"), "utf8");

const checks = [
  [index.includes("webkitdirectory"), "フォルダ選択 input が必要です"],
  [app.includes("XSLTProcessor"), "XSLTProcessor による変換処理が必要です"],
  [app.includes("attachShadow"), "XSL表示はShadow DOMで隔離する必要があります"],
  [app.includes("window.print"), "印刷ボタンの処理が必要です"],
  [app.includes("preparePrintLayout"), "印刷前に表示幅を調整する処理が必要です"],
  [app.includes("parseCsv"), "CSVプレビュー処理が必要です"],
  [app.includes("getStylesheetHref"), "xml-stylesheet 検出処理が必要です"],
];

const failures = checks.filter(([ok]) => !ok).map(([, message]) => message);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("Smoke check passed.");
