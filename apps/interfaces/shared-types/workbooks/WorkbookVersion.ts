function nextWorkbookVersion(version: string): string {
  const current = Number.parseInt(version, 10);
  return String(Number.isNaN(current) ? 1 : current + 1);
}

export { nextWorkbookVersion };
