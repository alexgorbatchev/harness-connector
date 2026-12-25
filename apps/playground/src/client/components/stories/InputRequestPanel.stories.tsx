import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { InputRequestPanel as Component } from "../InputRequestPanel";
import { fixture_input } from "./fixtures";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/InputRequestPanel",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { request: fixture_input, remaining: 1, onRespond: fn() },
  async play({ args, canvas, userEvent }) {
    const submit = canvas.getByRole("button", { name: "Submit" });
    await expect(submit).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Plain text" }));
    await expect(submit).toBeEnabled();
    await userEvent.click(submit);
    await expect(args.onRespond).toHaveBeenCalledWith({ action: "submit", answers: { format: ["plain"] } });
  },
};

export { Default as InputRequestPanel };
