// In a browser "Copy invite link" copies the address of the game. An app:// address means nothing to a friend,
// so the app copies the table code and the page to play on instead.
const { contextBridge } = require("electron");
contextBridge.executeInMainWorld({ func: () => {
  const clip = navigator.clipboard, write = clip.writeText.bind(clip);
  clip.writeText = (text) => {
    const code = /^app:\/\/.*[?&]room=(\w+)/.exec(text)?.[1];
    return write(code ? `Join my Pieceful table with the code ${code}: https://gianneangely.itch.io/pieceful` : text);
  };
} });
