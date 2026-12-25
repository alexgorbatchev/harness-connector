import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { DiffView as Component } from "../DiffView";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/DiffView",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { diff: "--- a/example.txt\n+++ b/example.txt\n@@ -1 +1 @@\n-before\n+after" },
  async play({ canvas }) {
    await expect(canvas.getByText("+after")).toHaveClass("text-success");
    await expect(canvas.getByText("-before")).toHaveClass("text-danger");
    await expect(canvas.getByText("+++ b/example.txt")).not.toHaveClass("text-success");
  },
};

export { Default as DiffView };
