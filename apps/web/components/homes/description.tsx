"use client";

import { DESCRIPTION_MAX } from "@liber/validators";
import { saveDescription } from "../../server/homes/actions";
import { Field, Textarea } from "../ui/form";
import { Part, type HomeTarget } from "./part";

export function Description({ description, target }: { description: string | null; target: HomeTarget }) {
  return (
    <Part action={saveDescription} id="description" saved={description ?? ""} target={target} title="Description">
      <Field hideLabel label="Description" name="description">
        <Textarea defaultValue={description ?? ""} max={DESCRIPTION_MAX} placeholder="What makes this home special? The light, the garden, what's new." rows={6} />
      </Field>
    </Part>
  );
}
