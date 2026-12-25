import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { Icon as Component } from "../Icon";
import { Check } from "lucide-react";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/Icon",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { icon: Check, size: "sm", tone: "success", label: "Complete" },
  async play({ canvas }) {
    await expect(canvas.getByLabelText("Complete")).toBeVisible();
    await expect(canvas.getByLabelText("Complete")).toHaveClass("text-success");
  },
};

export { Default as Icon };
