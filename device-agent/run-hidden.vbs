' Starts the JCA Device Agent in the background (no window). Used by install-windows.bat.
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
sh.Run "node """ & dir & "\agent.js""", 0, False
