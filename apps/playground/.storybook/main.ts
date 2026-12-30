import { defineStorybookConfig } from "@alexgorbatchev/bun-browser-test/storybook";

export default defineStorybookConfig({
  stories: ["../src/client/components/stories/*.stories.tsx"],
});
