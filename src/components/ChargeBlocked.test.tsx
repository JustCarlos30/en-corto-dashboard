import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { ChargeBlockedNotice, StatusBadge } from "./ui";

afterEach(cleanup);

describe("sin CLABE activa: solo asistencia", () => {
  it("el cobro aprobado así se lee «Solo asistencia», no «Ofrecido»", () => {
    render(<StatusBadge status="offered" attendanceOnly />);
    expect(screen.getByText("Solo asistencia")).toBeTruthy();
    cleanup();
    render(<StatusBadge status="offered" />);
    expect(screen.getByText("Ofrecido")).toBeTruthy();
    cleanup();
    // Una vez pagado manda el estado real (no aplica en este modo, pero nunca
    // tapa un «¡Ya cayó!»).
    render(<StatusBadge status="verified" attendanceOnly />);
    expect(screen.getByText("¡Ya cayó!")).toBeTruthy();
  });

  it("el aviso dice que no se cobra y lleva a la CLABE", () => {
    render(
      <MemoryRouter>
        <ChargeBlockedNotice />
      </MemoryRouter>,
    );
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("no se cobra nada");
    expect(
      screen.getByRole("link", { name: "Ver mi CLABE" }).getAttribute("href"),
    ).toBe("/ajustes");
  });
});
