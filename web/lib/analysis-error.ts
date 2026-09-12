/** Recognize the specific catalog failure, not unrelated missing files. */
export function missingDefinitionId(error: string): string | null {
  return /component definition not found:\s*[^\r\n]*?[\\/]([^\\/\r\n]+)\.xml(?=\s|$)/.exec(error)?.[1] ?? null;
}

export function analysisErrorMessage(error: string, language: 'ja' | 'en'): string {
  const id = missingDefinitionId(error);
  if (!id) return error;
  return language === 'ja'
    ? `このビークルに必要なブロック定義が見つかりません。\n不足しているDefinition ID: ${id}\n\nコンポーネントMODを使用している場合は、ビークルに付属するBINファイルを「車両ファイル」欄へ追加して、もう一度解析してください。BINが複数ある場合は、まとめて追加できます。\n\nすでにBINを追加している場合は、このビークル用のファイルか確認してください。MODを使用していない場合は、ゲームのDefinitionsフォルダを選び直してください。`
    : `A block definition required by this vehicle could not be found.\nMissing Definition ID: ${id}\n\nIf this vehicle uses component mods, add the BIN files supplied with it to the Vehicle file section, then analyze again. You can add multiple BIN files together.\n\nIf you already added BIN files, check that they belong to this vehicle. If the vehicle does not use mods, select your game's Definitions folder again.`;
}
