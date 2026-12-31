import { returnHome } from "../../server/homes/actions";
import { ConfirmButton } from "../ui/confirm-button";
import { ActionForm, SubmitButton } from "../ui/form";

/** Takes a home out of the archive. One that was sold asks first: nobody should offer it again by a wrong press. */
export function BringBack({ className, homeId, sold }: { className: string; homeId: string; sold: boolean }) {
  if (!sold) return <ActionForm action={returnHome} fields={{ homeId }}><SubmitButton className={className}>Bring it back</SubmitButton></ActionForm>;
  return (
    <ConfirmButton action={returnHome} className={className} confirm="Bring it back" danger={false} fields={{ homeId }} label="Bring it back" title="Did the sale not happen?">
      <p>You said that this home is sold. If you bring it back, you can invite buyers to it again. The chats that ended stay ended.</p>
    </ConfirmButton>
  );
}
