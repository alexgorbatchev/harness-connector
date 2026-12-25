import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { WorkGroup as Component } from "../WorkGroup";
import { fixture_command } from "./fixtures";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/WorkGroup",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: {
    items: [
      fixture_command,
      ...["Inspect config", "Read docs", "Run report"].map((query) => ({
        kind: "webSearch" as const,
        id: query,
        query,
        status: "completed" as const,
      })),
    ],
    isActive: false,
  },
  async play({ canvas, userEvent }) {
    await expect(canvas.queryByText("example-check")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Show 1 more" }));
    await expect(canvas.getByText("example-check")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Show less" }));
    await expect(canvas.queryByText("example-check")).not.toBeInTheDocument();
  },
};

export { Default as WorkGroup };
