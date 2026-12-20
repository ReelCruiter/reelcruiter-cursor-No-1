import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";
import {
  TOAST_DESKTOP_MIN_WIDTH_PX,
  toastPositionForViewport,
} from "@/lib/toastPosition";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/** Desktop toasts sit bottom-right; phones keep top-centre. */
function useToastPosition() {
  const [position, setPosition] = useState(() =>
    toastPositionForViewport(
      typeof window === "undefined" ? 0 : window.innerWidth,
    ),
  );
  useEffect(() => {
    const mql = window.matchMedia(
      `(min-width: ${TOAST_DESKTOP_MIN_WIDTH_PX}px)`,
    );
    const apply = () =>
      setPosition(toastPositionForViewport(window.innerWidth));
    apply();
    mql.addEventListener("change", apply);
    return () => mql.removeEventListener("change", apply);
  }, []);
  return position;
}

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();
  const position = useToastPosition();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      position={position}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
