import { Option } from "effect";
import { ReceivedNotice } from "@yaltt/model";
import { Pre } from "../../lib/ui/Pre";

type NoticeDetailsProps = {
  notice: ReceivedNotice;
};

export const NoticeDetails = ({ notice }: NoticeDetailsProps) => (
  <details className="border border-neutral rounded p-2">
    <summary className="cursor-pointer">
      {Option.getOrElse(notice.notice_type, () => "Unknown notice")}
      {" · "}
      {notice.created.toLocaleString()}
    </summary>
    <Pre>{JSON.stringify(notice.payload, null, 2)}</Pre>
  </details>
);
