import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { ProviderBadge as Component } from "../ProviderBadge";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/ProviderBadge",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { provider: "codex", size: "md" },
  async play({ canvas }) {
    await expect(canvas.getByLabelText("Codex")).toHaveTextContent(/^X$/);
    await expect(canvas.getByLabelText("Codex")).toBeVisible();
  },
};

export { Default as ProviderBadge };
