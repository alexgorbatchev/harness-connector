import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, spyOn } from "storybook/test";

import { App as Component } from "../App";
import { playgroundApi } from "../../lib/playgroundApi";

import { createStoryStore } from "./helpers";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/App",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { store: createStoryStore() },
  beforeEach() {
    const usage = spyOn(playgroundApi, "usage").mockResolvedValue({ days: [] });
    return () => usage.mockRestore();
  },
  async play({ canvas, userEvent }) {
    const originalUrl = location.href;
    try {
      await expect(canvas.getByRole("heading", { name: "What should we work on?" })).toBeVisible();
      await userEvent.click(canvas.getByRole("button", { name: /Review a sample/ }));
      await expect(canvas.getByRole("heading", { name: "Review a sample" })).toBeVisible();
      await userEvent.keyboard("{Control>}{Shift>}O{/Shift}{/Control}");
      await expect(canvas.getByRole("heading", { name: "What should we work on?" })).toBeVisible();
    } finally {
      history.replaceState(null, "", originalUrl);
    }
  },
};

export { Default as App };
