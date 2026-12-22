<?php

namespace App\Http\Controllers;

use App\Models\LikelyQuestion;
use App\Models\LikelyTopic;
use App\Models\Message;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Admin → Game questions: the "Who's most likely to…" questions by topic. Admins can add,
 * edit, turn off, move and delete them, and upload a batch from a CSV or pasted lines.
 */
class GameQuestionController extends Controller
{
    /** Most rows one upload may hold. */
    public const MAX_IMPORT_ROWS = 1000;

    public function index(): Response
    {
        $asked = $this->timesAsked();

        return Inertia::render('admin/games', [
            'topics' => LikelyTopic::orderBy('position')->orderBy('id')
                ->with(['questions' => fn ($q) => $q->orderBy('id')])
                ->get()
                ->map(fn (LikelyTopic $t) => [
                    'id' => $t->id,
                    'key' => $t->key,
                    'title' => $t->title,
                    'questions' => $t->questions->map(fn (LikelyQuestion $q) => [
                        'id' => $q->id,
                        'text' => $q->text,
                        'active' => $q->active,
                        'asked' => $asked[$q->id] ?? 0,
                    ])->all(),
                ]),
            'maxRows' => self::MAX_IMPORT_ROWS,
        ]);
    }

    public function storeTopic(Request $request): RedirectResponse
    {
        $data = $request->validate(['title' => ['required', 'string', 'max:80']]);
        $topic = $this->topicFor($data['title']);

        Inertia::flash('toast', ['type' => 'success', 'message' => "Topic \"{$topic->title}\" added."]);

        return back();
    }

    public function updateTopic(Request $request, LikelyTopic $topic): RedirectResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:80', Rule::unique('likely_topics', 'title')->ignore($topic->id)],
        ]);

        // The key stays the same (games in progress remember topics by key).
        $topic->update(['title' => trim($data['title'])]);
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Topic renamed.']);

        return back();
    }

    public function destroyTopic(LikelyTopic $topic): RedirectResponse
    {
        $count = $topic->questions()->count();
        $topic->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => "Topic \"{$topic->title}\" deleted."]);

        return back();
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'likely_topic_id' => ['required', 'integer', 'exists:likely_topics,id'],
            'text' => ['required', 'string', 'max:250'],
        ]);
        $text = $this->cleanOrFail($data['text']);

        if ($this->exists($text)) {
            throw ValidationException::withMessages(['text' => 'That question is already on the list.']);
        }

        LikelyQuestion::create(['likely_topic_id' => $data['likely_topic_id'], 'text' => $text, 'active' => true]);
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Question added.']);

        return back();
    }

    public function update(Request $request, LikelyQuestion $question): RedirectResponse
    {
        $data = $request->validate([
            'likely_topic_id' => ['sometimes', 'integer', 'exists:likely_topics,id'],
            'text' => ['sometimes', 'string', 'max:250'],
            'active' => ['sometimes', 'boolean'],
        ]);

        if (array_key_exists('text', $data)) {
            $data['text'] = $this->cleanOrFail($data['text']);

            if ($this->exists($data['text'], $question->id)) {
                throw ValidationException::withMessages(['text' => 'That question is already on the list.']);
            }
        }

        $question->update($data);
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Question saved.']);

        return back();
    }

    public function destroy(LikelyQuestion $question): RedirectResponse
    {
        $question->delete();
        Inertia::flash('toast', ['type' => 'success', 'message' => 'Question deleted.']);

        return back();
    }

    /**
     * A batch of questions: a CSV file (topic,question per row) or pasted lines. A row with
     * only a question goes to the topic picked on the form. Topics are matched by name and
     * made if new; questions already on the list are skipped.
     */
    public function import(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'file' => ['nullable', 'file', 'max:1024', 'mimes:csv,txt', 'mimetypes:text/plain,text/csv,application/csv,text/x-csv,application/vnd.ms-excel'],
            'text' => ['nullable', 'string', 'max:200000'],
            'likely_topic_id' => ['nullable', 'integer', 'exists:likely_topics,id'],
        ]);

        $raw = $request->hasFile('file') ? (string) file_get_contents($request->file('file')->getRealPath()) : ($data['text'] ?? '');
        $raw = preg_replace('/^\xEF\xBB\xBF/', '', $raw) ?? $raw; // Excel's BOM

        if (trim($raw) === '') {
            throw ValidationException::withMessages(['file' => 'Choose a CSV file or paste some questions.']);
        }

        if (! mb_check_encoding($raw, 'UTF-8')) {
            $raw = mb_convert_encoding($raw, 'UTF-8', 'Windows-1252');
        }

        $rows = $this->rows($raw, empty($data['likely_topic_id']));

        if (count($rows) > self::MAX_IMPORT_ROWS) {
            throw ValidationException::withMessages(['file' => 'That has '.count($rows).' rows; upload at most '.self::MAX_IMPORT_ROWS.' at a time.']);
        }

        $fallback = isset($data['likely_topic_id']) ? LikelyTopic::find($data['likely_topic_id']) : null;
        $added = 0;
        $skipped = 0;
        $noTopic = 0;
        $newTopics = [];

        DB::transaction(function () use ($rows, $fallback, &$added, &$skipped, &$noTopic, &$newTopics) {
            $seen = LikelyQuestion::pluck('text')->map(fn ($t) => mb_strtolower($t))->flip()->all();

            foreach ($rows as [$topicName, $question]) {
                $text = LikelyQuestion::clean($question);

                if ($text === null) {
                    continue;
                }

                if (isset($seen[mb_strtolower($text)])) {
                    $skipped++;

                    continue;
                }

                if ($topicName !== null) {
                    $before = LikelyTopic::count();
                    $topic = $this->topicFor($topicName);

                    if (LikelyTopic::count() > $before) {
                        $newTopics[] = $topic->title;
                    }
                } else {
                    $topic = $fallback;
                }

                if (! $topic) {
                    $noTopic++;

                    continue;
                }

                LikelyQuestion::create(['likely_topic_id' => $topic->id, 'text' => $text, 'active' => true]);
                $seen[mb_strtolower($text)] = true;
                $added++;
            }
        });

        if ($added === 0 && $noTopic > 0) {
            throw ValidationException::withMessages(['likely_topic_id' => 'Some rows have no topic: add a topic column or pick a topic for them.']);
        }

        $message = "{$added} question(s) added";
        $message .= $skipped ? ", {$skipped} already on the list" : '';
        $message .= $noTopic ? ", {$noTopic} skipped (no topic)" : '';
        $message .= $newTopics ? '. New topics: '.implode(', ', $newTopics) : '';

        Inertia::flash('toast', ['type' => $added ? 'success' : 'info', 'message' => $message.'.']);

        return back();
    }

    /** A sample CSV to fill in (also handy as a full export). */
    public function export(Request $request): StreamedResponse
    {
        $all = $request->boolean('all');

        return response()->streamDownload(function () use ($all) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['topic', 'question'], escape: '');

            if ($all) {
                LikelyQuestion::with('topic')->orderBy('likely_topic_id')->orderBy('id')->each(
                    fn (LikelyQuestion $q) => fputcsv($out, [$this->safeCell($q->topic->title), $this->safeCell($q->text)], escape: ''),
                );
            } else {
                fputcsv($out, ['At work', 'forget their lunch in the office fridge?'], escape: '');
                fputcsv($out, ['Just for fun', 'win a karaoke contest?'], escape: '');
                fputcsv($out, ['Road trips', 'pack snacks for the whole team?'], escape: '');
            }

            fclose($out);
        }, $all ? 'game-questions.csv' : 'game-questions-template.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /**
     * Rows as [topic or null, question]. With a header row, or no topic picked on the form,
     * a line is "topic, question". Otherwise (pasted questions for the picked topic) the part
     * before the first comma only counts as a topic when it names one that exists, so a
     * question with a comma in it stays whole.
     *
     * @return list<array{0: ?string, 1: string}>
     */
    private function rows(string $raw, bool $twoColumns): array
    {
        $rows = [];
        $lines = array_values(array_filter(preg_split('/\r\n|\r|\n/', $raw) ?: [], fn ($l) => trim($l) !== ''));
        $known = LikelyTopic::pluck('title')->map(fn ($t) => mb_strtolower($t))->flip()->all();

        foreach ($lines as $i => $line) {
            $cells = array_map('trim', str_getcsv($line, ',', '"', ''));

            // A header row ("topic,question") is skipped, and means every row has a topic column.
            if ($i === 0 && mb_strtolower($cells[0]) === 'topic') {
                $twoColumns = true;

                continue;
            }

            $topic = count($cells) >= 2 && $cells[0] !== '' && ! str_ends_with($cells[0], '?') ? $cells[0] : null;

            if ($topic !== null && ($twoColumns || isset($known[mb_strtolower($topic)]))) {
                $rows[] = [Str::limit($topic, 80, ''), implode(', ', array_slice($cells, 1))];
            } else {
                // A question on its own (maybe with commas): the topic picked on the form.
                $rows[] = [null, count($cells) === 1 ? $cells[0] : trim($line, " \t\"")];
            }
        }

        return $rows;
    }

    private function topicFor(string $title): LikelyTopic
    {
        $title = trim(Str::limit(preg_replace('/\s+/u', ' ', $title) ?? $title, 80, ''));
        $existing = LikelyTopic::whereRaw('lower(title) = ?', [mb_strtolower($title)])->first()
            ?? LikelyTopic::where('key', Str::slug($title))->first();

        if ($existing) {
            return $existing;
        }

        $base = Str::slug($title) ?: 'topic';
        $key = $base;
        $n = 2;

        while (LikelyTopic::where('key', $key)->exists()) {
            $key = $base.'-'.$n++;
        }

        return LikelyTopic::create(['key' => $key, 'title' => $title, 'position' => (int) LikelyTopic::max('position') + 1]);
    }

    private function cleanOrFail(string $text): string
    {
        return LikelyQuestion::clean($text)
            ?? throw ValidationException::withMessages(['text' => 'Type the question.']);
    }

    private function exists(string $text, ?int $except = null): bool
    {
        return LikelyQuestion::whereRaw('lower(text) = ?', [mb_strtolower($text)])
            ->when($except, fn ($q) => $q->whereKeyNot($except))->exists();
    }

    /** Stops a spreadsheet from treating a cell as a formula. */
    private function safeCell(string $value): string
    {
        return preg_match('/^[=+\-@\t\r]/', $value) ? "'".$value : $value;
    }

    /** @return array<int, int> question id => times asked in games */
    private function timesAsked(): array
    {
        $counts = [];

        Message::where('kind', 'game')->get(['meta'])->each(function (Message $m) use (&$counts) {
            if (($m->meta['game'] ?? null) === 'likely') {
                foreach ($m->meta['asked'] ?? [] as $id) {
                    $counts[$id] = ($counts[$id] ?? 0) + 1;
                }
            }
        });

        return $counts;
    }
}
