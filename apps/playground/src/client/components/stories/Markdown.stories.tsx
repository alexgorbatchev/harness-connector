import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { Markdown as Component } from "../Markdown";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/Markdown",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { markdown: "## Example\n\n[Guide](https://example.test/guide)\n\n~~Old note~~" },
  async play({ canvas }) {
    await expect(canvas.getByRole("heading", { name: "Example" })).toBeVisible();
    const link = canvas.getByRole("link", { name: "Guide" });
    await expect(link).toHaveAttribute("href", "https://example.test/guide");
    await expect(link).toHaveAttribute("rel", "noreferrer");
    await expect(canvas.getByText("Old note").tagName).toBe("DEL");
  },
};

export { Default as Markdown };
