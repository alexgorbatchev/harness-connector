import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { Notice as Component } from "../Notice";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/Notice",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { message: "Example connection interrupted.", onDismiss: fn() },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Example connection interrupted.");
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));
    await expect(args.onDismiss).toHaveBeenCalledOnce();
  },
};

export { Default as Notice };
