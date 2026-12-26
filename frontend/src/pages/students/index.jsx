import { useState } from "react";
import { Page, Tabs } from "../../ui";
import { AddStudent } from "./AddStudent";
import { Find } from "./Find";
import { RollNumbers } from "./RollNumbers";

export default function Students() {
  const [round, setRound] = useState(0);
  return (
    <Page title="Students">
      <Tabs
        tabs={{
          "Find & manage": <Find key={round} />,
          "Add student": <AddStudent onAdded={() => setRound(round + 1)} />,
          "Roll numbers": <RollNumbers />,
        }}
      />
    </Page>
  );
}
