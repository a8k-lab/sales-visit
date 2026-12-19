// Compare rendered Telegram text without tying functional tests to HTML tags.
export const visibleText = (text) =>
  text
    .replaceAll(/<\/?(?:b|code)>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
