"""Exercise the native Windows dialog of the disposable Electron test process."""
import sys
import time
from pathlib import Path
import tempfile
import win32con
import win32gui
import win32process
import psutil

pid = int(sys.argv[1])
value = sys.argv[2]
overwrite = sys.argv[3:] == ["overwrite"]
if value != "cancel":
    path=Path(value).resolve()
    assert path.parent.parent == Path(tempfile.gettempdir()).resolve()
    assert path.parent.name.startswith("reels-native-")
    assert path.name in ("snimak.mp4", "provjera.srt", "exports")
    if path.name == "exports":
        assert path.is_dir()
    if path.suffix == ".srt":
        if overwrite:
            assert path.read_bytes() == b"reels-disposable-test"
        else:
            assert not path.exists()

def belongs(handle):
    return win32process.GetWindowThreadProcessId(handle)[1] in allowed

for _ in range(120):
    allowed={pid,*(p.pid for p in psutil.Process(pid).children(recursive=True))}
    dialogs = []
    def collect(hwnd,index):
        if index==35 and belongs(hwnd):
            print(win32gui.GetClassName(hwnd),win32gui.IsWindowVisible(hwnd))
        if belongs(hwnd) and win32gui.GetClassName(hwnd)=="#32770" and win32gui.IsWindowVisible(hwnd):
            dialogs.append(hwnd)
    win32gui.EnumWindows(collect,_)
    if len(dialogs)==1:
        hwnd=dialogs[0]
        time.sleep(.4)
        if value=="cancel":
            win32gui.PostMessage(hwnd, win32con.WM_COMMAND,win32con.IDCANCEL,0)
            print("native cancel")
            break
        edits=[]
        def collect_edit(h,_):
            if win32gui.GetClassName(h)=="Edit" and win32gui.IsWindowVisible(h) and belongs(h):
                edits.append(h)
        win32gui.EnumChildWindows(hwnd,collect_edit,None)
        if len(edits)!=1:
            continue
        win32gui.SendMessage(edits[0],win32con.WM_SETTEXT,0,str(path))
        assert win32gui.SendMessage(edits[0],win32con.WM_GETTEXTLENGTH,0,0)==len(str(path))
        win32gui.PostMessage(hwnd,win32con.WM_COMMAND,win32con.IDOK,0)
        if overwrite:
            assert path.suffix == ".srt"
            for retry in range(60):
                time.sleep(.1)
                dialogs.clear()
                win32gui.EnumWindows(collect, None)
                owned = [d for d in dialogs if win32gui.GetWindow(d,win32con.GW_OWNER) == hwnd]
                if len(owned) != 1:
                    continue
                modal = owned[0]
                if modal == hwnd or not belongs(modal) or not win32gui.IsWindowVisible(modal):
                    continue
                if win32gui.GetClassName(modal) != "#32770":
                    continue
                assert path.read_bytes() == b"reels-disposable-test"
                buttons = []
                def inspect_button(control, _):
                    if win32gui.GetClassName(control) == "Button" and belongs(control):
                        text = win32gui.GetWindowText(control).replace("&","").lower()
                        print("confirmation",win32gui.GetDlgCtrlID(control),text)
                        if text in ("yes","da","replace","zamijeni","zameni"):
                            buttons.append(control)
                win32gui.EnumChildWindows(modal,inspect_button,None)
                if len(buttons)!=1:
                    continue
                button = buttons[0]
                win32gui.PostMessage(button,win32con.BM_CLICK,0,0)
                print("confirmed overwrite")
                break
            else:
                raise RuntimeError("No overwrite confirmation for disposable SRT")
        if path.is_dir():
            time.sleep(1)
            if win32gui.IsWindow(hwnd) and belongs(hwnd) and win32gui.IsWindowVisible(hwnd):
                print("Confirm selected directory")
                win32gui.PostMessage(hwnd,win32con.WM_COMMAND,win32con.IDOK,0)
        print("native accept",path.suffix)
        break
    time.sleep(.1)
else:
    raise RuntimeError("No unique file dialog for this test process")
