import type { Preview } from "@storybook/react-vite";

import "../src/client/styles.css";

const preview: Preview = {
  parameters: { layout: "fullscreen" },
  beforeEach() {
    document.documentElement.classList.add("dark");
    return () => document.documentElement.classList.remove("dark");
  },
};

export default preview;
