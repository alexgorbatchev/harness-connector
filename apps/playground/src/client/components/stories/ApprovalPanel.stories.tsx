import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { ApprovalPanel as Component } from "../ApprovalPanel";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/ApprovalPanel",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: {
    request: {
      requestId: "approval-1",
      turnId: "turn-1",
      itemId: null,
      kind: "command",
      title: "Run a check",
      detail: "example-check",
      reason: "Verify the example",
    },
    remaining: 2,
    onDecision: fn(),
  },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("region", { name: "Approval required" })).toHaveTextContent("example-check");
    await expect(canvas.getByText("+1 more")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Always allow this session" }));
    await expect(args.onDecision).toHaveBeenCalledWith("acceptForSession");
  },
};

export { Default as ApprovalPanel };
