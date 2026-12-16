' Starts the LLM wiki dashboard (dashboard\server.mjs) without a window. Run at logon by the
' "AI-Agents-Dashboard" scheduled task; a second copy exits at once (pid file + port check).
Set sh = CreateObject("WScript.Shell")
home = sh.ExpandEnvironmentStrings("%USERPROFILE%")
sh.Run "node --no-warnings """ & home & "\.agents\dashboard\server.mjs""", 0, False
