import { useSearchParams } from "react-router-dom";
import { Page } from "../../ui";
import { Search } from "./Search";
import { Student } from "./Student";

export default function Billing() {
  const [params, setParams] = useSearchParams();
  const student = Number(params.get("student"));
  return (
    <Page title="Collect fees" hint="Find a student, enter what is being paid now, then issue the receipt.">
      {student ? (
        <Student key={student} id={student} wantedYear={Number(params.get("year"))} onClose={() => setParams({})} />
      ) : (
        <Search onPick={(id, year) => setParams({ student: id, ...(year ? { year } : {}) })} />
      )}
    </Page>
  );
}
