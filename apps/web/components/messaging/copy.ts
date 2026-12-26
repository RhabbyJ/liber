import { toast } from "../ui/toast";

export const copyText = (text: string) =>
  navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("This browser doesn't allow copying. Select the text instead."));
