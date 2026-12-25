import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { UrlWaitBanner as Component } from "../UrlWaitBanner";
import { fixture_wait } from "./fixtures";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/UrlWaitBanner",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { wait: fixture_wait, onDismiss: fn() },
  async play({ args, canvas, userEvent }) {
    const status = canvas.getByRole("status");
    await expect(status).toHaveTextContent("example.test");
    await expect(status).not.toHaveTextContent("/confirm");
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));
    await expect(args.onDismiss).toHaveBeenCalledOnce();
  },
};

export { Default as UrlWaitBanner };
