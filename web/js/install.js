/** "Install" button: use the browser's own prompt when it gave us one, otherwise explain how. */
export async function install(prompt, showHelp) {
  if (!prompt) return showHelp();
  await prompt.prompt();
  await prompt.userChoice;
}
