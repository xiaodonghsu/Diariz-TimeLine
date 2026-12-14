import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll, type Mock } from "vitest";

const roomStub = {
  currentRoom: { id: "p1", isPersonal: true } as { id: string; isPersonal: boolean },
  recordingSectionId: null as string | null,
};
vi.mock("./rooms", () => ({ useRoom: () => roomStub }));
vi.mock("./api", () => ({
  api: { uploadFile: vi.fn().mockResolvedValue({ id: "r1" }) },
  apiErrorMessage: (e: unknown) => String(e),
}));

vi.mock("mediabunny", () => ({
  ALL_FORMATS: [],
  BlobSource: class {},
  Input: class {
    getPrimaryAudioTrack = async () => ({
      getDurationFromMetadata: async () => 62,
      getFirstTimestamp: async () => 0,
    });
    dispose() {}
  },
}));

import { api } from "./api";
import { UploadProvider, useUpload } from "./uploadContext";

/// `target` is the explicit drop target passed through to uploadFiles - `undefined` means the caller gave
/// none (the Upload button), so the placement preference decides.
function Harness({ target, name }: { target?: { sectionId: string | null }; name: string }) {
  const { uploadFiles } = useUpload();
  return (
    <button onClick={() => uploadFiles([new File(["x"], name, { type: "audio/webm", lastModified: Date.parse("2026-12-15T00:00:00Z") })], target)}>
      go
    </button>
  );
}

function renderHarness(target?: { sectionId: string | null }, name = "clip-20261214001212.webm") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <UploadProvider>
        <Harness target={target} name={name} />
      </UploadProvider>
    </QueryClientProvider>,
  );
}

function confirmUpload() {
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
}

describe("UploadProvider", () => {
  // jsdom does not implement the native modal API.
  beforeAll(() => {
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: { configurable: true, value() { this.setAttribute("open", ""); } },
      close: { configurable: true, value() { this.removeAttribute("open"); } },
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  });

  beforeEach(() => {
    vi.clearAllMocks();
    roomStub.currentRoom = { id: "p1", isPersonal: true };
    roomStub.recordingSectionId = null;
  });

  it.each(["clip-20261214001212.webm", "clip-2026-12-14-00-12-12.webm", "clip220261214001212.webm"])(
    "prefills the local start from a UTC filename and waits for confirmation (%s)",
    async (filename) => {
      renderHarness(undefined, filename);
      fireEvent.click(screen.getByText("go"));
      const expected = new Date("2026-12-14T00:12:12Z");
      const wallTime = new Date(expected.getTime() - expected.getTimezoneOffset() * 60_000)
        .toISOString().slice(0, 19);
      expect((screen.getByLabelText("Recording start time") as HTMLInputElement).value).toBe(wallTime);
      expect(api.uploadFile).not.toHaveBeenCalled();
      confirmUpload();
      await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
      expect((api.uploadFile as Mock).mock.calls[0][4]).toBe(expected.getTime());
    },
  );

  it("falls back to last modified minus audio duration for an invalid filename date", async () => {
    renderHarness(undefined, "clip-2026-11-31-00-00-00.webm");
    fireEvent.click(screen.getByText("go"));
    const expected = new Date("2026-12-14T23:58:58Z");
    const wallTime = new Date(expected.getTime() - expected.getTimezoneOffset() * 60_000)
      .toISOString().slice(0, 19);
    await waitFor(() => expect((screen.getByLabelText("Recording start time") as HTMLInputElement).value).toBe(wallTime));
    confirmUpload();
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
    expect((api.uploadFile as Mock).mock.calls[0][4]).toBe(expected.getTime());
  });

  it("sends the manually edited local time", async () => {
    renderHarness();
    fireEvent.click(screen.getByText("go"));
    const edited = "2020-01-01T08:00:13";
    fireEvent.change(screen.getByLabelText("Recording start time"), { target: { value: edited } });
    confirmUpload();
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
    expect((api.uploadFile as Mock).mock.calls[0][4]).toBe(new Date(edited).getTime());
  });

  it("cancels before sending any file", () => {
    renderHarness();
    fireEvent.click(screen.getByText("go"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Recording start time")).toBeNull();
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it("files an upload into the folder the placement preference resolves to", async () => {
    // Same preference (Settings -> Recordings) that decides where a recorded take lands - an uploaded file
    // is a recording too, so it follows the same rule rather than always landing in Ungrouped.
    roomStub.recordingSectionId = "sec-7";
    renderHarness();
    fireEvent.click(screen.getByText("go"));
    confirmUpload();
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
    expect((api.uploadFile as Mock).mock.calls[0][3]).toBe("sec-7"); // the sectionId argument
  });

  it("lets an explicit drop target beat the placement preference", async () => {
    // Dropping files onto the list is an instruction about where they go, so it outranks the preference.
    roomStub.recordingSectionId = "sec-pref";
    renderHarness({ sectionId: "sec-dropped-on" });
    fireEvent.click(screen.getByText("go"));
    confirmUpload();
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
    expect((api.uploadFile as Mock).mock.calls[0][3]).toBe("sec-dropped-on");
  });

  it("treats a drop at the top level as Ungrouped, even when the preference names a folder", async () => {
    // The override has to survive being null - otherwise `?? preference` would quietly refile a drop onto
    // the room root into whatever SpecificFolder points at, which is the opposite of what was asked.
    roomStub.recordingSectionId = "sec-pref";
    renderHarness({ sectionId: null });
    fireEvent.click(screen.getByText("go"));
    confirmUpload();
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
    expect((api.uploadFile as Mock).mock.calls[0][3]).toBeNull();
  });

  it("sends no folder for a drop into a shared room, whatever the drop target", async () => {
    // A shared-room upload shares into that room with an ungrouped personal placement, so a folder id from
    // either source must not ride along.
    roomStub.currentRoom = { id: "eng-room", isPersonal: false };
    renderHarness({ sectionId: "sec-dropped-on" });
    fireEvent.click(screen.getByText("go"));
    confirmUpload();
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
    expect((api.uploadFile as Mock).mock.calls[0][3]).toBeNull();
  });

  it("sends no folder for an upload into a shared room", async () => {
    // Mirrors recording into a shared room: the file is shared there and its personal-room placement stays
    // ungrouped, so a personal folder id must not ride along.
    roomStub.currentRoom = { id: "eng-room", isPersonal: false };
    roomStub.recordingSectionId = "sec-7";
    renderHarness();
    fireEvent.click(screen.getByText("go"));
    confirmUpload();
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
    expect((api.uploadFile as Mock).mock.calls[0][2]).toBe("eng-room");
    expect((api.uploadFile as Mock).mock.calls[0][3]).toBeNull();
  });

  it("shares an upload into the current shared room", async () => {
    roomStub.currentRoom = { id: "eng-room", isPersonal: false };
    renderHarness();
    fireEvent.click(screen.getByText("go"));
    confirmUpload();
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
    expect((api.uploadFile as Mock).mock.calls[0][2]).toBe("eng-room"); // the roomId argument
  });

  it("uploads to the personal room with no roomId", async () => {
    roomStub.currentRoom = { id: "p1", isPersonal: true };
    renderHarness();
    fireEvent.click(screen.getByText("go"));
    confirmUpload();
    await waitFor(() => expect(api.uploadFile).toHaveBeenCalled());
    expect((api.uploadFile as Mock).mock.calls[0][2]).toBeNull();
  });
});
