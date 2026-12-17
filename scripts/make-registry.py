#!/usr/bin/env python3
"""Source of truth for the tool registry. Edit here, run to regenerate src/registry.json."""
import json, pathlib

# slug | name | category | description | icon | popular(1/0)
RAW = """
merge-pdf|Merge PDF|PDF|Combine multiple PDF files into one document|🧩|1
split-pdf|Split PDF|PDF|Split a PDF into separate pages or page ranges|✂️|1
compress-pdf|Compress PDF|PDF|Reduce PDF file size in your browser|🗜️|1
jpg-to-pdf|JPG to PDF|PDF|Convert JPG and PNG images into a PDF|🖼️|1
pdf-to-jpg|PDF to JPG|PDF|Convert PDF pages into JPG images|📄|1
pdf-to-text|PDF to Text|PDF|Extract plain text from a PDF file|📝|0
pdf-to-markdown|PDF to Markdown|PDF|Extract PDF text as Markdown|⬇️|0
rotate-pdf|Rotate PDF|PDF|Rotate PDF pages 90, 180 or 270 degrees|🔄|0
delete-pdf-pages|Delete PDF Pages|PDF|Remove unwanted pages from a PDF|🗑️|0
extract-pdf-pages|Extract PDF Pages|PDF|Save selected pages as a new PDF|📑|0
rearrange-pdf|Rearrange PDF Pages|PDF|Reorder pages in a PDF document|🔀|0
add-page-numbers|Add Page Numbers|PDF|Add page numbers to every PDF page|🔢|0
add-watermark-pdf|Add Watermark to PDF|PDF|Stamp text watermark across PDF pages|💧|0
extract-images-pdf|Extract Images from PDF|PDF|Pull embedded images out of a PDF|🎞️|0
text-to-pdf|Text to PDF|PDF|Turn plain text into a clean PDF|✍️|0
crop-pdf|Crop PDF Pages|PDF|Trim margins from PDF pages|📐|0
sign-pdf|Sign PDF|PDF|Draw your signature and place it on a PDF|🖊️|0
compress-image|Compress Image|Image|Reduce image file size with quality control|🗜️|1
resize-image|Resize Image|Image|Change image width and height in pixels|↔️|1
resize-image-kb|Resize Image to Exact KB|Image|Compress an image to a target size like 20KB or 50KB|🎯|1
photo-resize-form|Photo Resize for Forms|Image|Resize photo to exact KB and dimensions for exam and govt forms|🪪|1
signature-resize|Signature Resize|Image|Resize signature image to exact KB for online forms|✒️|1
convert-image|Image Converter|Image|Convert between PNG, JPG and WebP|🔁|1
heic-to-jpg|HEIC to JPG|Image|Convert iPhone HEIC photos to JPG|🍎|1
crop-image|Crop Image|Image|Crop an image to any area or aspect ratio|✂️|0
rotate-flip-image|Rotate & Flip Image|Image|Rotate or mirror an image|🔄|0
black-and-white|Black & White Photo|Image|Convert a photo to grayscale|⬛|0
invert-colors|Invert Image Colors|Image|Create a negative of your image|🌗|0
pixelate-image|Pixelate Image|Image|Blur faces or areas with pixelation|🧱|0
blur-image|Blur Image|Image|Apply adjustable blur to an image|🌫️|0
sharpen-image|Sharpen Image|Image|Make a soft image look crisper|🔍|0
add-border-image|Add Border to Image|Image|Add a coloured frame around an image|🖼️|0
rounded-corners|Rounded Corners|Image|Round the corners of an image with transparency|⭕|0
join-images|Join Images|Image|Stitch images side by side or stacked|🧵|0
split-image|Split Image|Image|Cut an image into grid pieces|🍰|0
collage-maker|Photo Collage Maker|Image|Combine photos into a collage grid|🎨|0
passport-photo|Passport Photo Maker|Image|Make passport-size photos on a printable sheet|📸|1
favicon-generator|Favicon Generator|Image|Create favicon PNGs and ICO from an image|⭐|0
image-size-checker|Image Size Checker|Image|Check image dimensions, format and file size|📏|0
image-to-text-ocr|Image to Text (OCR)|Image|Extract text from an image using OCR in your browser|🔠|1
upscale-image|Upscale Image|Image|Enlarge an image to 2x or 4x size|🔎|0
color-palette-extractor|Colour Palette Extractor|Image|Extract dominant colours from an image|🎨|0
color-picker-image|Colour Picker from Image|Image|Pick exact colour codes from any image|💧|0
exif-viewer|Image Metadata (EXIF) Viewer|Metadata & Privacy|See camera, date, settings and GPS hidden in a photo|🔎|1
exif-remover|Remove Image Metadata|Metadata & Privacy|Strip EXIF and GPS location data from a photo|🧹|1
edit-image-metadata|Edit Image Metadata|Metadata & Privacy|View and edit EXIF tags of a JPG photo|✏️|0
gps-from-photo|GPS Location from Photo|Metadata & Privacy|Find where a photo was taken from its GPS data|📍|0
pdf-metadata|PDF Metadata Viewer|Metadata & Privacy|See title, author and creator stored in a PDF|📄|0
pdf-metadata-editor|PDF Metadata Editor & Remover|Metadata & Privacy|Edit or remove title, author and other PDF metadata|🧹|0
file-checksum|File Checksum Verifier|Metadata & Privacy|Compute SHA-256 and SHA-1 hash of any file|🔐|0
word-counter|Word Counter|Text|Count words, characters, sentences and reading time|🔢|1
case-converter|Case Converter|Text|Convert text to UPPER, lower, Title, camelCase and more|Aa|1
remove-duplicate-lines|Remove Duplicate Lines|Text|Delete repeated lines from a list|🧹|0
sort-lines|Sort Lines|Text|Sort lines A-Z, Z-A or by length|↕️|0
remove-extra-spaces|Remove Extra Spaces|Text|Clean up double spaces and blank lines|␣|0
find-and-replace|Find & Replace|Text|Replace words or patterns in text|🔍|0
text-diff|Text Difference Checker|Text|Compare two texts and highlight differences|⚖️|0
lorem-ipsum|Lorem Ipsum Generator|Text|Generate placeholder text for designs|📜|0
slug-generator|Slug Generator|Text|Create clean URL slugs from titles|🔗|0
reverse-text|Reverse Text|Text|Reverse characters, words or lines|↩️|0
remove-line-breaks|Remove Line Breaks|Text|Join broken lines into paragraphs|↵|0
text-to-speech|Text to Speech|Text|Listen to any text read aloud in your browser|🔊|0
extract-emails-urls|Extract Emails & URLs|Text|Pull all emails and links out of text|📧|0
json-formatter|JSON Formatter & Validator|Developer|Format, validate and minify JSON|{ }|1
json-to-csv|JSON to CSV|Developer|Convert JSON arrays to CSV|⇄|0
csv-to-json|CSV to JSON|Developer|Convert CSV data to JSON|⇄|0
xml-formatter|XML Formatter|Developer|Format and validate XML|🏷️|0
sql-formatter|SQL Formatter|Developer|Beautify SQL queries|🗄️|0
base64|Base64 Encode / Decode|Developer|Encode or decode Base64 text and files|🔡|1
url-encode|URL Encode / Decode|Developer|Percent-encode or decode URLs|🔗|0
jwt-decoder|JWT Decoder|Developer|Decode JSON Web Token header and payload|🎫|1
uuid-generator|UUID Generator|Developer|Generate random UUID v4 values|🆔|0
hash-generator|Hash Generator|Developer|MD5-style SHA-1, SHA-256 and SHA-512 hashes of text|#️⃣|0
regex-tester|Regex Tester|Developer|Test regular expressions with live matches|🧪|1
hex-rgb|HEX to RGB Converter|Developer|Convert colour codes between HEX, RGB and HSL|🎨|0
css-minifier|CSS Minifier|Developer|Minify CSS to reduce file size|🎨|0
js-minifier|JavaScript Minifier|Developer|Minify JavaScript code safely|📜|0
html-formatter|HTML Formatter|Developer|Beautify messy HTML markup|🌐|0
cron-generator|Cron Expression Generator|Developer|Build cron schedules with plain-English preview|⏰|0
timestamp-converter|Unix Timestamp Converter|Developer|Convert epoch timestamps to dates and back|🕐|0
markdown-to-html|Markdown to HTML|Developer|Convert Markdown to HTML with live preview|⬇️|0
color-shades|Colour Shades Generator|Developer|Generate tints and shades of any colour|🌈|0
gradient-generator|CSS Gradient Generator|Developer|Create CSS gradients visually|🌈|0
box-shadow-generator|Box Shadow Generator|Developer|Design CSS box-shadows with sliders|⬛|0
html-entities|HTML Entities Encoder|Developer|Encode special characters as HTML entities|&amp;|0
csv-to-excel|CSV to Excel|Excel & Data|Convert CSV files to Excel .xlsx|📗|1
excel-to-csv|Excel to CSV|Excel & Data|Convert Excel sheets to CSV|📗|0
merge-csv|Merge CSV Files|Excel & Data|Combine multiple CSV files into one|🧩|0
split-csv|Split CSV|Excel & Data|Split a big CSV into smaller files|✂️|0
csv-remove-duplicates|Remove Duplicates from CSV|Excel & Data|Delete duplicate rows in CSV data|🧹|0
csv-viewer|CSV Viewer & Editor|Excel & Data|View and edit CSV as a table|📊|0
excel-to-json|Excel to JSON|Excel & Data|Convert Excel sheets to JSON|📗|0
json-to-excel|JSON to Excel|Excel & Data|Convert JSON data to an Excel file|📗|0
resume-builder|Resume Builder|Office & Business|Build a clean resume and download it as PDF|📄|1
invoice-generator|Invoice Generator|Office & Business|Create GST-ready invoices and download as PDF|🧾|1
rent-receipt|Rent Receipt Generator|Office & Business|Generate rent receipts for HRA claims|🏠|1
salary-slip|Salary Slip Generator|Office & Business|Create monthly salary slips as PDF|💼|0
quotation-maker|Quotation Maker|Office & Business|Make price quotations for clients|💬|0
visiting-card|Visiting Card Maker|Office & Business|Design a simple visiting/business card|💳|0
cover-letter|Cover Letter Maker|Office & Business|Write a job cover letter from a template|✉️|0
gst-calculator|GST Calculator|Office & Business|Add or remove GST from any amount|🧾|1
amount-in-words|Amount in Words|Office & Business|Convert numbers to English words (Indian system)|🔤|0
gst-validator|GST Number Validator|Office & Business|Validate GSTIN format and checksum|✅|0
pan-validator|PAN Format Validator|Office & Business|Check PAN card number format|🪪|0
percentage-calculator|Percentage Calculator|Calculators|Percentage of, increase, decrease and difference|%|1
age-calculator|Age Calculator|Calculators|Exact age in years, months and days|🎂|1
date-difference|Date Difference Calculator|Calculators|Days between two dates|📅|0
working-days|Working Days Calculator|Calculators|Count business days between dates|💼|0
discount-calculator|Discount Calculator|Calculators|Sale price and savings from discount percent|🏷️|0
emi-calculator|EMI Calculator|Calculators|Loan EMI, total interest and repayment|🏦|1
sip-calculator|SIP Calculator|Calculators|Mutual fund SIP returns estimator|📈|1
compound-interest|Compound Interest Calculator|Calculators|Growth of savings with compound interest|📈|0
unit-converter|Unit Converter|Calculators|Length, weight, temperature, data and more|📏|1
currency-converter|Currency Converter|Calculators|Convert currencies with live ECB reference rates|💱|1
bmi-calculator|BMI Calculator|Calculators|Body mass index and healthy range|⚖️|0
calorie-calculator|Calorie / BMR Calculator|Calculators|Daily calorie needs by activity level|🔥|0
bill-splitter|Bill Splitter|Calculators|Split a bill fairly among friends|🧾|0
tip-calculator|Tip Calculator|Calculators|Tip amount and per-person total|🪙|0
cgpa-calculator|CGPA / Percentage Calculator|Calculators|Convert CGPA to percentage and back|🎓|1
attendance-calculator|Attendance Calculator|Calculators|Classes needed to reach target attendance|🎓|0
qr-generator|QR Code Generator|Generators|Create QR codes for text and links|🔳|1
wifi-qr|Wi-Fi QR Generator|Generators|QR code guests scan to join your Wi-Fi|📶|0
upi-qr|UPI Payment QR Generator|Generators|Create a UPI payment QR code|💸|1
barcode-generator|Barcode Generator|Generators|Generate CODE128, EAN and other barcodes|🏷️|0
password-generator|Password Generator|Generators|Strong random passwords with options|🔑|1
password-strength|Password Strength Checker|Generators|Check how strong a password is|🛡️|0
username-generator|Username Generator|Generators|Creative username ideas|👤|0
fake-data|Fake Data Generator|Generators|Dummy names, emails and addresses for testing|🎭|0
hashtag-generator|Hashtag Generator|Generators|Hashtags for Instagram and social posts|#️⃣|0
color-palette|Colour Palette Generator|Generators|Random harmonious colour palettes|🎨|0
pomodoro|Pomodoro Timer|Daily & Fun|25-minute focus timer with breaks|🍅|1
stopwatch|Stopwatch|Daily & Fun|Stopwatch with lap times|⏱️|0
countdown-timer|Countdown Timer|Daily & Fun|Set a timer with alarm sound|⏲️|0
todo-list|To-Do List|Daily & Fun|Simple task list saved in your browser|✅|0
notepad|Online Notepad|Daily & Fun|Notes saved automatically in your browser|🗒️|0
timezone-converter|Time Zone Converter|Daily & Fun|Convert meeting times across time zones|🌍|1
world-clock|World Clock|Daily & Fun|Current time in major cities|🌐|0
spin-wheel|Spin the Wheel|Daily & Fun|Random picker wheel for names and choices|🎡|0
coin-flip|Coin Flip|Daily & Fun|Heads or tails, instantly|🪙|0
dice-roller|Dice Roller|Daily & Fun|Roll one or more dice|🎲|0
team-generator|Random Team Generator|Daily & Fun|Split names into random teams|👥|0
random-number|Random Number Generator|Daily & Fun|Random numbers in any range|🎰|0
instagram-resizer|Instagram Photo Resizer|Social Media|Resize photos for Instagram post, story and reel|📷|1
youtube-thumbnail|YouTube Thumbnail Maker|Social Media|Create 1280x720 thumbnails with text|▶️|1
profile-picture-resizer|Profile Picture Resizer|Social Media|Crop profile photos for LinkedIn, WhatsApp and more|👤|0
og-image-generator|Open Graph Image Generator|Social Media|Create social share images for links|🔗|0
protect-pdf|Protect PDF|PDF|Add a password to a PDF so only people with it can open it|🔒|1
unlock-pdf|Unlock PDF|PDF|Remove the password from a PDF you know the password for|🔓|1
compare-pdf|Compare PDF|PDF|Compare two PDFs page by page and spot differences|⚖️|0
redact-pdf|Redact PDF|PDF|Black out sensitive areas of a PDF permanently|⬛|0
flatten-pdf|Flatten PDF|PDF|Flatten form fields and annotations into the page|🫓|0
pdf-header-footer|PDF Header & Footer|PDF|Add header and footer text to every PDF page|📰|0
bates-numbering|Bates Numbering|PDF|Stamp Bates numbers on PDF pages for legal documents|🔢|0
n-up-pdf|N-Up PDF|PDF|Print multiple PDF pages on one sheet|🔲|0
split-pdf-by-size|Split PDF by Size|PDF|Split a large PDF into parts under a size limit|✂️|0
alternate-mix-pdf|Alternate & Mix PDF|PDF|Interleave pages from two PDFs (odd/even scans)|🔀|0
grayscale-pdf|Grayscale PDF|PDF|Convert a colour PDF to black and white|⬜|0
html-to-pdf|HTML to PDF|PDF|Convert HTML code or a web page snippet to PDF|🌐|0
scan-to-pdf|Scan to PDF|PDF|Use your camera to scan documents into a PDF|📷|1
fill-pdf-form|Fill PDF Form|PDF|Fill in PDF form fields and download the result|📝|0
meme-generator|Meme Generator|Image|Add top and bottom text to any image|😂|1
chart-maker|Chart Maker|Image|Create bar, line and pie charts from your data|📊|1
circle-crop|Circle Crop Image|Image|Crop a photo into a circle with transparency|⭕|0
photo-censor|Photo Censor|Image|Blur or pixelate faces and sensitive areas|🕶️|0
watermark-image|Watermark Image|Image|Add a text watermark to a photo|💧|0
add-text-image|Add Text to Image|Image|Write styled text over any image|✍️|0
gif-maker|GIF Maker|Image|Turn a set of images into an animated GIF|🎞️|1
svg-to-png|SVG to PNG|Image|Convert SVG vector graphics to PNG at any size|🖼️|0
image-to-base64|Image to Base64|Image|Convert an image to a Base64 data URI for code|🔡|0
bulk-resize-images|Bulk Resize Images|Image|Resize or compress many images at once, download as ZIP|📦|1
change-image-dpi|Change Image DPI|Image|Set image DPI to 200 or 300 for print and forms|📏|0
screenshot-beautifier|Screenshot Beautifier|Image|Add gradient background, padding and shadow to screenshots|✨|0
voice-recorder|Voice Recorder|Video & Audio|Record audio from your microphone and download it|🎙️|1
screen-recorder|Screen Recorder|Video & Audio|Record your screen in the browser and download the video|🖥️|1
audio-trimmer|Audio Trimmer|Video & Audio|Cut a section out of an audio file|✂️|0
audio-converter|Audio Converter|Video & Audio|Convert audio between MP3, WAV and OGG|🔁|0
volume-booster|Volume Booster|Video & Audio|Make a quiet audio file louder|🔊|0
audio-speed-changer|Audio Speed Changer|Video & Audio|Speed up or slow down audio playback|⏩|0
ringtone-maker|Ringtone Maker|Video & Audio|Cut any song into a phone ringtone|📱|0
mp4-to-mp3|MP4 to MP3|Video & Audio|Extract MP3 audio from a video file|🎵|1
trim-video|Trim Video|Video & Audio|Cut the start and end off a video|🎬|0
mute-video|Mute Video|Video & Audio|Remove the audio track from a video|🔇|0
speech-to-text|Speech to Text|Text|Dictate with your microphone and get typed text|🎤|1
text-to-handwriting|Text to Handwriting|Text|Turn typed text into handwriting on notebook paper|✒️|1
bionic-reading|Bionic Reading Converter|Text|Bold the first letters of words for faster reading|👁️|0
fancy-font-generator|Fancy Font Generator|Text|Stylish Unicode fonts for bios and posts|𝓕|1
text-repeater|Text Repeater|Text|Repeat text, words or emojis many times|🔁|0
dictionary|Dictionary & Thesaurus|Text|Meanings, synonyms and pronunciation of English words|📖|0
zip-maker|ZIP Maker|File Tools|Pack files into a ZIP archive|🗜️|1
unzip-extractor|Unzip Extractor|File Tools|Open a ZIP file and download its contents|📂|1
epub-to-pdf|EPUB to PDF|File Tools|Convert an EPUB ebook into a readable PDF|📚|0
docx-to-txt|DOCX to TXT|File Tools|Extract plain text from a Word document|📄|0
txt-to-docx|TXT to DOCX|File Tools|Turn plain text into a Word document|📄|0
file-size-converter|File Size Converter|File Tools|Convert between bytes, KB, MB, GB and TB|💾|0
scientific-calculator|Scientific Calculator|Calculators|Trig, log, powers, roots and constants|🧮|1
mortgage-calculator|Mortgage Calculator|Calculators|Home loan payment, interest and amortisation|🏠|0
income-tax-calculator|Income Tax Calculator|Calculators|Estimate Indian income tax, old vs new regime|🧾|1
salary-calculator|Salary Calculator|Calculators|CTC to in-hand monthly salary estimate|💼|1
percentage-change|Percentage Change Calculator|Calculators|Increase or decrease between two values|📈|0
fraction-calculator|Fraction Calculator|Calculators|Add, subtract, multiply and simplify fractions|➗|0
gpa-calculator|GPA Calculator|Calculators|Grade point average from subjects and credits|🎓|0
grade-calculator|Grade Calculator|Calculators|Marks needed in the final exam for your target grade|🎓|0
calendar-maker|Calendar Maker|Daily & Fun|Create a printable monthly calendar|📅|0
habit-tracker|Habit Tracker|Daily & Fun|Track daily habits, saved in your browser|✅|0
flashcard-maker|Flashcard Maker|Daily & Fun|Make study flashcards and flip through them|🃏|0
typing-speed-test|Typing Speed Test|Daily & Fun|Measure your typing WPM and accuracy|⌨️|1
mic-test|Microphone Test|Daily & Fun|Check your mic level before a call|🎙️|0
webcam-test|Webcam Test|Daily & Fun|Preview your camera before a meeting|📷|0
keyboard-test|Keyboard Test|Daily & Fun|Test every key on your keyboard|⌨️|0
dead-pixel-test|Dead Pixel Test|Daily & Fun|Check your screen for dead or stuck pixels|🖥️|0
code-to-image|Code to Image|Developer|Turn code snippets into beautiful shareable images|💻|1
css-glassmorphism|CSS Glassmorphism Generator|Developer|Frosted-glass CSS cards with live preview|🧊|0
css-clip-path|CSS Clip-Path Generator|Developer|Create polygon clip-paths visually|✂️|0
css-loader-generator|CSS Loader Generator|Developer|Copy-paste loading spinner CSS animations|⏳|0
color-mixer|Colour Mixer|Developer|Mix two colours and get the exact result code|🎨|0
contrast-checker|Contrast Checker|Developer|Check text/background contrast for accessibility|♿|0
meta-tag-generator|Meta Tag Generator|Developer|SEO and social meta tags for your web page|🏷️|0
json-tree-viewer|JSON Tree Viewer|Developer|Explore JSON as an expandable tree|🌳|0
logo-maker|Logo Maker|Office & Business|Simple text logo maker with icons and colours|🎨|1
poster-maker|Poster Maker|Office & Business|Design posters for events and offers|🪧|0
invitation-maker|Invitation Maker|Office & Business|Birthday and event invitation cards|💌|0
certificate-maker|Certificate Maker|Office & Business|Achievement and appreciation certificates|🏆|0
blank-pdf-maker|Blank PDF Maker|PDF|Create blank, ruled, grid or dotted PDF pages|📄|0
pdf-page-counter|PDF Page Counter & Info|PDF|Count PDF pages and see page sizes and document info|🔢|0
bulk-file-renamer|Bulk File Renamer|File Tools|Rename many files with a pattern and download as ZIP|🏷️|1
duplicate-file-finder|Duplicate File Finder|File Tools|Find exact duplicate files by hash, in your browser|👯|0
split-join-file|Split & Join File|File Tools|Split a large file into parts and join parts back|🧩|0
text-file-merger|Text File Merger|File Tools|Merge multiple text files into one|📚|0
photo-filters|Photo Filters|Image|Sepia, vintage, cool and warm photo filters|🎞️|1
aspect-ratio-calculator|Aspect Ratio Calculator|Image|Simplify ratios and resize by aspect ratio|📐|0
make-image-transparent|Make Image Transparent|Image|Remove white or a chosen colour from an image|🫥|0
reading-time-calculator|Reading Time Calculator|Text|Reading and speaking time for any text|⏱️|0
word-frequency-counter|Word Frequency Counter|Text|Most used words in your text with counts|📊|0
text-summariser|Text Summariser|Text|Shorten long text with an extractive summary|✂️|0
morse-code-translator|Morse Code Translator|Text|Convert text to Morse code and back, with sound|📡|0
text-binary-converter|Text to Binary Converter|Text|Convert text to binary code and back|01|0
yaml-to-json|YAML to JSON|Developer|Convert YAML config to JSON|🔁|0
json-to-yaml|JSON to YAML|Developer|Convert JSON to clean YAML|🔁|0
xml-to-json|XML to JSON|Developer|Convert XML data to JSON|🏷️|0
markdown-table-generator|Markdown Table Generator|Developer|Build Markdown tables visually|▦|0
utm-link-builder|UTM Link Builder|Developer|Add UTM tracking parameters to any link|🔗|0
browser-info|My Browser & Screen Info|Developer|See your browser, screen, language and timezone info|🖥️|0
csv-column-extractor|CSV Column Extractor|Excel & Data|Keep only the columns you choose from a CSV|📗|0
transpose-csv|Transpose CSV|Excel & Data|Swap CSV rows and columns|🔄|0
id-card-maker|ID Card Maker|Office & Business|Design an ID card with photo and download it|🪪|1
offer-letter-maker|Offer Letter Maker|Office & Business|Create a job offer letter for a candidate|💼|0
resignation-letter-maker|Resignation Letter Maker|Office & Business|Write a polite resignation letter|✉️|0
leave-application-maker|Leave Application Maker|Office & Business|Write a leave application for office or school|🌴|0
email-signature-generator|Email Signature Generator|Office & Business|Create a professional HTML email signature|✒️|0
fd-calculator|FD Calculator|Calculators|Fixed deposit maturity value and interest|🏦|1
rd-calculator|RD Calculator|Calculators|Recurring deposit maturity value and interest|🏦|0
ppf-calculator|PPF Calculator|Calculators|Public Provident Fund growth year by year|🇮🇳|1
fuel-cost-calculator|Fuel Cost Calculator|Calculators|Trip fuel cost from distance and mileage|⛽|0
electricity-bill-calculator|Electricity Bill Calculator|Calculators|Estimate your electricity bill from units used|💡|0
date-add-subtract|Date Add / Subtract Calculator|Calculators|Add or subtract days, months and years from a date|📅|0
sleep-calculator|Sleep Calculator|Calculators|Best bedtime and wake-up times by sleep cycles|😴|0
metronome|Metronome|Daily & Fun|Online metronome with tap tempo for practice|🎵|0
whatsapp-link-generator|WhatsApp Link Generator|Social Media|Create a wa.me chat link with a prefilled message|💬|1
height-calculator|Height Calculator|Calculators|Convert height units and estimate a child's adult height|📏|1
ideal-weight-calculator|Ideal Weight Calculator|Calculators|Healthy weight range for your height|⚖️|0
body-fat-calculator|Body Fat Calculator|Calculators|Estimate body fat with the US Navy formula|🧍|0
water-intake-calculator|Water Intake Calculator|Calculators|How much water to drink daily for your weight|💧|0
face-blur-privacy|Face Blur for Privacy|Image|Automatically detect and blur faces in a photo on your device|🕶️|1
background-remover|Background Remover|Image|Remove a photo background on your device, best for people|✂️|1
photo-to-sketch|Photo to Sketch|Image|Turn a photo into a pencil sketch drawing|✏️|0
signature-extractor|Signature Extractor|Image|Extract a signature from a photo as transparent PNG|✒️|0
object-detector|Object Detector in Photo|Image|Detect and label objects in a photo on your device|🔍|0
sentiment-analyzer|Sentiment Analyzer|Text|Check if text sounds positive, negative or neutral|💬|0
keyword-extractor|Keyword Extractor|Text|Find the most important keywords in any text|🔑|0
language-detector|Language Detector|Text|Detect the language of a piece of text|🌍|0
study-notes-maker|Study Notes Maker|Text|Turn long text into headings and bullet notes|📚|1
quiz-generator|Quiz Generator from Text|Generators|Make fill-in-the-blank quiz questions from text|❓|0
resume-score-checker|Resume Score Checker|Office & Business|Score your resume text and get improvement tips|📄|1
spam-message-checker|Spam Message Checker|Metadata & Privacy|Check a message for common spam and scam signals|🚨|0
air-canvas|Air Canvas — 3D Painting|Daily & Fun|Draw glowing 3D-style art in the air with hand gestures|🎨|1
hand-gesture-detector|Hand Gesture Detector|Daily & Fun|Detect hand gestures live with your camera, on your device|✋|0
air-piano|Air Piano|Daily & Fun|Play piano notes by moving your hand in front of the camera|🎹|0
face-filter-camera|Face Filter Camera|Daily & Fun|Fun glasses, hat and moustache filters with your camera|🤳|0
motion-detector-camera|Motion Detector Camera|Daily & Fun|Detect movement with your camera, fully private and local|📹|0
hand-fruit-ninja|Hand Fruit Ninja|Daily & Fun|Slice flying fruit with your hand in front of the camera|🍉|1
bubble-pop|Bubble Pop Game|Daily & Fun|Pop bubbles by touching them in the air with your finger|🫧|1
air-drum-kit|Air Drum Kit|Daily & Fun|Play a drum kit in the air with hand tracking|🥁|1
gesture-dj|Gesture DJ|Daily & Fun|Control music effects with your hand height and position|🎧|0
virtual-try-on|Virtual Try-On|Daily & Fun|Try glasses, hats and masks that follow your face|🕶️|1
smile-photo-booth|Smile Photo Booth|Daily & Fun|Camera auto-clicks your photo when you smile|😄|0
sign-language-alphabet|Sign Language Alphabet|Daily & Fun|Show hand signs and see the ASL letter, with practice mode|🤟|0
posture-corrector|Posture Corrector|Daily & Fun|Camera warns you when you slouch at your desk|🧍|1
pushup-squat-counter|Push-up & Squat Counter|Daily & Fun|Count your reps automatically with body tracking|💪|0
shape-painter-3d|3D Shape Painter|Daily & Fun|Create and rotate 3D-style shapes with your hand|🧊|0
loan-amortization-schedule|Loan Amortization Schedule|Calculators|Full month-by-month loan repayment table with CSV download|📉|0
time-duration-calculator|Time Duration Calculator|Calculators|Duration between two times, add or subtract time|⏱️|0
meeting-cost-calculator|Meeting Cost Calculator|Office & Business|See what a meeting really costs your team|💸|0
rent-vs-buy-calculator|Rent vs Buy Calculator|Calculators|Compare renting vs buying a home over the years|🏠|0
credit-card-payoff-calculator|Credit Card Payoff Calculator|Calculators|Months and interest to clear your card balance|💳|0
roman-numeral-converter|Roman Numeral Converter|Generators|Convert numbers to Roman numerals and back|🏛️|0
contact-card-qr|Contact Card QR Maker|Generators|Make a vCard QR code people can scan to save your contact|📇|0
qr-code-scanner|QR Code Scanner|Developer|Scan a QR code from an image, fully on your device|📷|1
barcode-scanner|Barcode Scanner|Developer|Decode a barcode from an image in your browser|🏷️|0
html-to-markdown|HTML to Markdown|Developer|Convert HTML code to clean Markdown text|🔁|0
subnet-calculator|Subnet Calculator|Developer|IPv4 subnet, network, broadcast and host range calculator|🌐|0
file-hash-compare|File Hash Compare|Metadata & Privacy|Check if two files are identical with SHA-256 hashes|🔐|0
image-metadata-batch-cleaner|Batch Photo Metadata Cleaner|Metadata & Privacy|Strip EXIF location data from many photos at once|🧹|0
whatsapp-chat-analyzer|WhatsApp Chat Analyzer|Text|Analyze an exported WhatsApp chat locally, counts only|💬|1
pdf-word-counter|PDF Word Counter|PDF|Count words, characters and reading time in a PDF|🔢|0
image-to-ascii-art|Image to ASCII Art|Image|Turn a photo into ASCII art text|🎞️|0
rock-paper-scissors|Rock Paper Scissors vs Computer|Daily & Fun|Play with hand gestures against the computer|✊|1
dont-smile-challenge|Don't Smile Challenge|Daily & Fun|How long can you keep a straight face on camera|😐|0
emoji-mimic-challenge|Emoji Mimic Challenge|Daily & Fun|Copy the emoji face and get scored by your camera|🤪|0
flappy-face|Flappy Face Game|Daily & Fun|Blink or open your mouth to flap through pipes|🐤|0
face-shape-finder|Face Shape Finder|Daily & Fun|Find your face shape and hairstyle tips with camera|💇|0
finger-math-kids|Finger Math for Kids|Daily & Fun|Answer maths questions by showing fingers to camera|🖐️|0
neon-skeleton-trails|Neon Skeleton & Light Trails|Daily & Fun|Glowing skeleton and fingertip light trails on camera|🌈|1
match-the-pose|Match the Pose Game|Daily & Fun|Copy the target pose and get a match score|🧘|0
study-focus-tracker|Study Focus Tracker|Daily & Fun|Camera tracks focus time and distractions while studying|📚|0
festival-poster-maker|Festival Poster & DP Maker|Office & Business|Make festival greeting posters and profile DPs|🪔|1
marriage-biodata-maker|Marriage Biodata Maker|Office & Business|Create an elegant marriage biodata with photo|💍|1
whatsapp-sticker-maker|WhatsApp Sticker Maker|Social Media|Turn a photo into a 512x512 WhatsApp sticker|🏷️|1
linkedin-carousel-maker|LinkedIn Carousel Maker|Social Media|Design multi-slide LinkedIn carousel posts|🎠|0
youtube-thumbnail-maker|YouTube Thumbnail Maker|Social Media|Make bold 1280x720 YouTube thumbnails|▶️|0
photo-to-cartoon|Photo to Cartoon|Image|Turn a photo into a cartoon-style image|🎨|0
name-picker|Random Name Picker|Daily & Fun|Pick a random winner from a list of names|🎲|0
photo-jigsaw-puzzle|Photo Jigsaw Puzzle|Daily & Fun|Turn your photo into a playable jigsaw puzzle|🧩|0
excel-compare-sheets|Excel Compare Two Sheets|Excel & Data|Compare two Excel or CSV files and see differences|🔍|0
kruti-dev-to-unicode|Kruti Dev to Unicode Converter|Text|Convert Kruti Dev Hindi typing to Unicode and back|अ|1
aadhaar-mask-maker|Aadhaar Mask & Print Maker|Metadata & Privacy|Mask first 8 Aadhaar digits locally before sharing|🪪|1
know-me-quiz-maker|Know-Me Quiz Maker|Daily & Fun|Make a quiz about yourself and share it by link|❓|0
hindi-typing-test|Hindi Typing Test|Daily & Fun|Test your Devanagari Hindi typing speed|⌨️|0
split-bill-friend|Split Bill Friend|Calculators|Split trip expenses with friends and settle who pays whom|🧾|1
voice-translator-indian-girl|Voice Translator — Indian Girl Voice|Video & Audio|Speak or type and hear it back in a sweet Indian girl voice|🎙️|1
""".strip()

tools = []
seen = set()
for line in RAW.splitlines():
    slug, name, cat, desc, icon, pop = [p.strip() for p in line.split("|")]
    assert slug not in seen, slug
    seen.add(slug)
    tools.append({"slug": slug, "name": name, "cat": cat, "desc": desc,
                  "icon": icon, "popular": pop == "1"})

out = pathlib.Path(__file__).resolve().parent.parent / "src" / "registry.json"
out.write_text(json.dumps(tools, ensure_ascii=False, indent=1))
from collections import Counter
print(len(tools), dict(Counter(t["cat"] for t in tools)))
