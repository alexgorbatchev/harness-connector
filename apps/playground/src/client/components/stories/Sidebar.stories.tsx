import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { Sidebar as Component } from "../Sidebar";
import { fixture_limits, fixture_thread } from "./fixtures";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/Sidebar",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: {
    threads: [fixture_thread],
    activeThreadId: fixture_thread.id,
    limits: fixture_limits,
    isUsageActive: false,
    connection: "open",
    now: fixture_thread.updatedAt,
    onNavigate: fn(),
    onDeleteThread: fn(),
  },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("button", { name: /Review a sample/ })).toHaveAttribute("aria-current", "page");
    await userEvent.click(canvas.getByRole("button", { name: /Usage limits/ }));
    await expect(args.onNavigate).toHaveBeenCalledWith("/usage");
    await userEvent.click(canvas.getByRole("button", { name: /New thread/ }));
    await expect(args.onNavigate).toHaveBeenCalledWith("/");
  },
};

export { Default as Sidebar };
