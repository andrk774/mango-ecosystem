// Conservative local warning for common accidental text pastes. Never store or
// echo the matched value. This is not OCR and cannot detect every possible key.
function checkAssistantText(text) {
  if (
    typeof text !== "string" ||
    /(?:password|passphrase|passwd|парол[ья]|secret|api[_-]?key|access[_-]?token|token|токен|ssid[_-]?pass|wifi[_-]?pass|private[_-]?key)["']?\s*(?:[:=]|\s)\s*["']?[^\s"',}]+|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[a-z0-9_\-.]+|AIza[\w-]{28,}|gh[pousr]_[a-z0-9]{15,}|sk-[a-z0-9_-]{15,}|https?:\/\/[^\s/]+:[^/\s]+@/iu.test(
      text,
    )
  )
    throw Error(
      "Возможны учётные данные. Удалите их и снова проверьте запрос.",
    );
}
if (typeof module !== "undefined") module.exports = checkAssistantText;
