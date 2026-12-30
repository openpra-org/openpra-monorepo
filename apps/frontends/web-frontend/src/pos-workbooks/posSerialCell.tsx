import { type JSX } from "react";

function PosSerialCell({ place }: { place: number }): JSX.Element {
  return <td className="pos-states__value pos-serial"><span>{place}</span></td>;
}

export { PosSerialCell };
