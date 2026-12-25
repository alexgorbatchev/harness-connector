import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { Composer as Component } from "../Composer";
import { fixture_models } from "./fixtures";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/Composer",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: {
    models: fixture_models,
    model: null,
    effort: null,
    permissionMode: "ask",
    isRunning: false,
    isDisabled: false,
    contextTokens: 250,
    contextWindow: 1000,
    placeholder: "Type a message",
    onModelChange: fn(),
    onEffortChange: fn(),
    onPermissionModeChange: fn(),
    onSend: fn(),
    onStop: fn(),
  },
  async play({ args, canvas, userEvent }) {
    const message = canvas.getByRole("textbox", { name: "Message" });
    await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled();
    await expect(canvas.getByText("25% context")).toBeVisible();
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Reasoning effort" }), "high");
    await expect(args.onEffortChange).toHaveBeenCalledWith("high");
    await userEvent.type(message, " Review this {Enter}");
    await expect(args.onSend).toHaveBeenCalledWith("Review this");
    await expect(message).toHaveValue("");
  },
};

export { Default as Composer };
