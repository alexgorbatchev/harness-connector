import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { WorkItem as Component } from "../WorkItem";
import { fixture_command } from "./fixtures";

const meta: Meta<typeof Component> = {
  component: Component,
  title: "@harness-connector/playground/client/components/WorkItem",
};
export default meta;

type Story = StoryObj<typeof Component>;

const Default: Story = {
  args: { item: fixture_command },
  render: (args) => (
    <ul>
      <Component {...args} />
    </ul>
  ),
  async play({ canvas, userEvent }) {
    const toggle = canvas.getByRole("button", { name: /example-check/ });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByTestId("WorkItem--details")).toHaveTextContent("[exit 2]");
  },
};

export { Default as WorkItem };
