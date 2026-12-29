import { useId, type MouseEvent } from "react";
import type { StateView } from "../protocol";

interface Props<T> {
  view: StateView;
  title: string;
  choices: readonly T[];
  value: T;
  name(choice: T): string;
  choose(choice: T, event: MouseEvent<HTMLElement>): void;
}

/** An option for the room: the host chooses, everyone else sees the choice. */
export function RoomSetting<T extends number | null>({
  view,
  title,
  choices,
  value,
  name,
  choose,
}: Props<T>) {
  const labelId = useId();
  if (view.host !== view.seat) {
    return (
      <p className="room-setting">
        {`${title}: `}
        {name(value)}
      </p>
    );
  }
  return (
    <div className="room-setting" role="group" aria-labelledby={labelId}>
      <span id={labelId}>{title}</span>
      <div className="choices">
        {choices.map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={choice === value}
            onClick={(e) => choose(choice, e)}
          >
            {name(choice)}
          </button>
        ))}
      </div>
    </div>
  );
}
