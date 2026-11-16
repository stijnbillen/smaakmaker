/**
 * The place where R-038 hooks in: the text of the page behind a link. Until that exists there is nothing to
 * read, so an import with only a link makes no recipe.
 */
export async function textFromLink(_link: string): Promise<string | null> {
  return null;
}
