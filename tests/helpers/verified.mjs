// For tests about saving posts (CSV fallback, body mapping, HTML cleaning): a passed check for these exact
// arguments, recorded the way check_article records one.
import { articleHtml } from '../../src/html.mjs';
import { recordVerification } from '../../src/verify.mjs';

const SEO = {
  summary: 'A short summary of the test article that is long enough for the rules.',
  meta_description: 'A meta description for the test article, long enough to pass the length rule of fifty characters.',
  tags: ['test', 'example', 'sample'],
};

export const verified = (args) => ({
  ...('id' in args ? {} : SEO),
  ...args,
  verification_id: recordVerification({ content: articleHtml(args.content), imageId: args.image_id ?? 1 }),
});
