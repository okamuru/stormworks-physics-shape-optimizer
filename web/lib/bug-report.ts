export function bugReportUrl(language: 'ja' | 'en'): string {
  const body = language === 'ja'
    ? '## 問題の内容\n\n\n## 再現手順\n1. \n\n## 期待した動作\n\n\n## 使用環境\n- SPSO Web\n- OS：\n- ブラウザとバージョン：\n\n## エラーメッセージ・スクリーンショット（任意）\n\n\n※報告内容は公開されます。個人情報や非公開ビークルは含めないでください。'
    : '## What happened?\n\n\n## Steps to reproduce\n1. \n\n## Expected behavior\n\n\n## Environment\n- SPSO Web\n- OS:\n- Browser and version:\n\n## Error message / screenshots (optional)\n\n\nReports are public. Do not include personal information or private vehicles.';
  const params = new URLSearchParams({ title: '[Web] ', body });
  return `https://github.com/okamuru/stormworks-physics-shape-optimizer/issues/new?${params}`;
}
