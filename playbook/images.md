# Images for articles

Every article has a featured image and more images inside the text (2 to 4 in all; 4 to 6 at maximum effort). Each one must
explain or show something the reader needs. No decoration, no repeats.

Images come only from find_images, from the user, or from an image tool the user chose: never copy one from another web page.
Never download a web image with curl, wget, a browser or a script: only this MCP's image tools may fetch one.

## The steps for each image

1. **Find:** `find_images` with 2 to 4 concrete words. Try 2 or 3 searches. It searches several free sources together;
   `source` picks one: `nasa` for space and Earth, `nature` for animals and plants, `art` for old paintings and objects,
   `pexels` and `pixabay` for everyday subjects (they need the user's free keys).
   Found a better free picture on another website? `use_web_image` opens its page and checks the licence. If the page
   refuses programs or gives no clear licence, don't use it another way: choose another picture, or ask the user to check
   and save it themselves.
2. **Look:** `fetch_image` shows you the picture and saves it in `fantasyarticles-images/<article id>` in your working
   folder (pass the folder's path as `folder`). Look at every image before you use it: right subject, right place and time,
   no watermark; if you are not sure, choose another. For history, check the era: clothes, buildings, machines, the date on
   its source page. For a person, make sure it is that person.
3. **Design the featured image:** `design_featured_image` (see "The featured image" below). Images inside the article:
   `edit_image` when it helps (crop, light corrections, and the same `grade` as the featured image, so the article looks
   like one set). Never change what a picture shows, and don't recolour historical photos. Look at the result.
4. **Upload:** `upload_image` with `image_ref` (unedited) or `file_path` (edited), alt text, and a caption for images inside
   the article. The licence and credit stay attached; edited copies say "edited".
5. **Place:** the featured image by its id (`image_id`). For the others, paste the `html` that `upload_image` returned
   into the content, next to the text it belongs to. Never write an `img` tag with another address.
6. **Report:** in `check_article`, `images_checked` says what each image shows and why it is right.

`check_article` refuses images that were not uploaded with `upload_image`, not looked at, without alt text or credit, used
twice, or under 600 pixels wide.

## The featured image

It is the first thing people see: on the home page, in search, on Facebook. Design it like a magazine art director, with the
punch of a video thumbnail. `design_featured_image` does the craft (colour grading, type, layout); you do the thinking.

1. **Plan before you search.** Write the article's main idea in one sentence (`plan.message`). Then ask: what single
   picture makes a stranger understand that idea in one second? A person, a place, an object, a moment, a contrast
   (before and after, small and huge)? Search for that, not for the article's title words.
2. **Choose strong photos.** One clear subject, good light, sharp, at least 1200 pixels wide, no words printed on it, no
   watermark. Two or three photos can tell more together (a contrast, a process, a person and their work): then pass
   them all, the main one first.
3. **Mark the subject.** For each photo, `subject` is the box around what must stay visible, in % of the photo:
   [left, top, right, bottom]. Look at the picture: a person standing in the middle is about [35, 5, 65, 100]. The
   designer never puts text on it and keeps it inside every crop.
4. **Write the headline.** 2 to 7 strong words that add to the picture, not the full article title and not a label
   for what the photo already shows: "Why hackers keep hitting banks", "The birthday puzzle that fools everyone".
   `highlight` one or two key words in the topic colour. `label` is the category name. No headline is fine too: some
   photos say everything (then leave `title` out).
5. **Compare the options.** You get up to 4 finished designs on a numbered sheet (text on the photo at the size the
   photo allows, the photo fading into a deep colour that holds the text, a side panel, a band, a lens (the band plus a
   round close-up of one detail across its edge), a spotlight (the photo dimmed except a bright oval on the subject),
   a big number (when the title has one: the number huge in the topic colour beside the photo), a duotone poster (the photo in two inks with a
   serif headline: strong for history, ideas and people), a print on paper (the photo as a taped
   instant print beside a serif headline: warm, personal, good for stories and how-tos), a callout (a ring on the key detail with a line to a small headline
   card: good for explainers), photos combined, an inset, the photo alone). For the lens and the callout, give the main
   photo a `detail` point [x, y] in % on the one thing worth a close-up: an eye, a face, a label, a tool. Judge them: the idea reads in one
   second, also small on a phone; the subject is fully visible; the headline is easy to read; colours look natural.
   `covers_subject` above 0% means the text touches the subject: choose another option unless it is only background.
   If none is right, try again: a better photo, a tighter subject box, another `layout` or `text_size`, or no title.
6. **Upload the chosen file** with `upload_image` and use its id as the featured image.

Colour: every photo gets a gentle correction (white balance, levels) and a grade by topic: cool for science, cinematic
for tech and business, clean for health, warm for life and culture, natural for earth. News and history photos only get
the correction: a news picture must show what happened. Black-and-white photos stay black and white. `grade` changes it.

## Which image tool? The user chooses

The built-in editor is ready and is the default. During setup, or when the user wants more, show these options and let the
user choose. `check_connection` lists which ones can work on this computer (`machine.image_options`); offer only those.

| Option | Good for | Needs |
|---|---|---|
| **Built-in designer and editor** (`design_featured_image`, `edit_image`) | designed featured images, colour grading, crops; every article | nothing: any system, x64 or ARM, no screen, no Python, free |
| **Canva** or another online design tool with an MCP server | designed thumbnails, templates, brand fonts | an account the user signs in to; some features need a paid plan |
| **GIMP** or another desktop editor with an MCP server | detailed retouching | the program installed, and a computer with a screen |
| **Image generation** (for example the imagegen skill, or the user's own image MCP) | illustrations of ideas nothing real can show | the user's own key; costs money for each image |

- Check the tool's current page before you offer it: name, price and what it needs change. Set up only what the user chose,
  after their yes, following its official instructions. If it doesn't work here, say so and use the built-in editor.
- Ask the user before anything that costs money, every time.
- Edited a licensed image in another tool? Upload it with `file_path` and `derived_from` (its `image_ref`), so its credit
  and licence stay. CC BY-SA pictures keep that licence after editing.
- A generated image is an illustration only, labelled "AI-generated image", and never stands in for a historical, news or
  documentary photo. Pass `generated: true`. History, biography, news and fact-check articles can't use them.
