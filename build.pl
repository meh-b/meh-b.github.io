#!/usr/bin/perl
#
# build.pl -- builds a static site from src/ into _site/
#
#   perl build.pl              build the site into _site/
#   perl build.pl serve        build it, then preview it at http://127.0.0.1:8080/
#   perl build.pl serve 8081   the same, on another port
#
# While previewing, saved changes are rebuilt automatically; reload the page
# to see them. The preview only accepts connections from this computer.
#
# Only modules that come with Perl are used, so nothing is downloaded.
#
# What it builds:
#   src/articles/*.html  articles -> /articles/<name>/  (header needs title: and date:)
#   src/*.html           pages    -> /<name>/           (index.html is the home page)
#   src/_includes/       templates: layout.html wraps every page,
#                        article.html wraps every article inside the layout,
#                        list-item.html (optional) is one entry of {{ articles }}
#   /search-index.json   the text of every article and page, for a search box
#                        (site.conf can turn it off with  search: no)
#   /feed.xml            an RSS feed of the newest articles
# Everything else in src/ (css/, js/, media/, fonts/ ...) is copied as-is.
# Names starting with "." or "_" are never published.
#
# A page lists articles, newest first, wherever it says {{ articles }}.
# Two optional header lines narrow the list:
#   list: Software   only articles whose header says  category: Software
#   limit: 5         only the newest five
# {{ list_count }} is how many articles matched, before the limit.
# Each article also gets a number in publication order: the oldest is 01.
#
# Every line in site.conf is also a default for every page and article: a
# template can use it by name, like {{ picture-code }}, and a header line
# with the same name changes it for that one page.

use strict;
use warnings;
use File::Basename qw(basename dirname);
use File::Copy qw(copy);
use File::Find qw(find);
use File::Path qw(make_path remove_tree);
use File::Spec;
use Time::Local qw(timegm);

$| = 1;    # show messages straight away

my $ROOT = File::Spec->rel2abs(dirname(__FILE__));
my $SRC  = "$ROOT/src";
my $OUT  = "$ROOT/_site";

my %SITE;      # settings from site.conf
my %WARNED;    # so each template note is shown once per build

my @DAY   = qw(Sun Mon Tue Wed Thu Fri Sat);
my @MONTH = qw(Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec);

# Named entities decoded for the search index (numbered ones like &#8592; always work)
my %ENTITY = (
    amp   => '&',        lt    => '<',        gt     => '>',        quot  => '"',
    apos  => "'",        nbsp  => ' ',        mdash  => "\x{2014}", ndash => "\x{2013}",
    hellip => "\x{2026}", lsquo => "\x{2018}", rsquo  => "\x{2019}", ldquo => "\x{201C}",
    rdquo => "\x{201D}", larr  => "\x{2190}", rarr   => "\x{2192}", copy  => "\x{A9}",
);

# File types for the preview server
my %TYPE = (
    html => 'text/html; charset=utf-8', css  => 'text/css; charset=utf-8',
    js   => 'text/javascript; charset=utf-8', json => 'application/json',
    xml  => 'application/xml',          txt  => 'text/plain; charset=utf-8',
    jpg  => 'image/jpeg', jpeg => 'image/jpeg', png  => 'image/png',  gif => 'image/gif',
    webp => 'image/webp', svg  => 'image/svg+xml', ico => 'image/x-icon',
    mp3  => 'audio/mpeg', m4a  => 'audio/mp4',  ogg  => 'audio/ogg',  wav => 'audio/wav',
    mp4  => 'video/mp4',  webm => 'video/webm', woff2 => 'font/woff2', woff => 'font/woff',
    pdf  => 'application/pdf',
);

# ------------------------------------------------------------------ build

sub build {
    %WARNED = ();
    %SITE = (title => 'My site', url => '', description => '',
             language => 'en', feed_items => 20, search => 'yes');
    %SITE = (%SITE, %{ read_settings(read_file("$ROOT/site.conf"), 'site.conf') })
        if -f "$ROOT/site.conf";

    # Read everything first, so a mistake stops the build before _site/ is touched.
    my $layout   = read_file("$SRC/_includes/layout.html");
    my $wrapper  = read_file("$SRC/_includes/article.html");
    my $item     = -f "$SRC/_includes/list-item.html"
                 ? read_file("$SRC/_includes/list-item.html") : undef;
    my @articles = sort { $b->{date} cmp $a->{date} || $a->{src} cmp $b->{src} } read_articles();
    my @pages    = read_pages();

    # Numbers in publication order: the list is newest first, so count down.
    my $number = @articles;
    $_->{number} = sprintf('%02d', $number--) for @articles;

    remove_tree($OUT);

    for my $article (@articles) {
        my %vars  = vars_for($article);
        my $inner = fill($wrapper, '_includes/article.html', %vars, content => $article->{body});
        write_file($article->{out}, fill($layout, '_includes/layout.html', %vars, content => $inner));
    }
    for my $page (@pages) {
        my @listed = articles_for($page, @articles);
        my %vars   = (vars_for($page), list_count => scalar @listed);
        my $limit  = $page->{meta}{limit};
        splice(@listed, $limit) if defined $limit && @listed > $limit;
        $vars{articles} = list_html($item, @listed);
        my $body = fill($page->{body}, $page->{src}, %vars);
        write_file($page->{out}, fill($layout, '_includes/layout.html', %vars, content => $body));
    }

    my $search = $SITE{search} !~ /^(?:no|false)\z/i;
    write_search_index(@articles, grep { $_->{url} ne '/' } @pages) if $search;
    my $in_feed = write_feed(@articles);
    my $copied  = copy_files();

    my @made = (count(scalar @articles, 'article'), count(scalar @pages, 'page'));
    push @made, 'the search index' if $search;
    push @made, 'an RSS feed of ' . count($in_feed, 'article');
    printf "Built %s and %s. Copied %s.\n",
        join(', ', @made[0 .. $#made - 1]), $made[-1], count($copied, 'other file');
}

# The articles a page lists: all of them, or only those in the category its
# list: line names.  list: all  also means all of them.
sub articles_for {
    my ($page, @articles) = @_;
    my $want = lc($page->{meta}{list} // 'all');
    return @articles if $want eq 'all';
    my @found = grep { lc($_->{meta}{category} // '') eq $want } @articles;
    warn "note: $page->{src} lists  category: $page->{meta}{list}  but no article has that category\n"
        unless @found;
    return @found;
}

# The HTML for {{ articles }}: list-item.html filled in for each article if
# the theme has one, otherwise the original dated lines.
sub list_html {
    my ($item, @articles) = @_;
    return join "\n", map { fill($item, '_includes/list-item.html', vars_for($_)) } @articles
        if defined $item;
    my $list = join "\n", map {
        sprintf '<p><span class="dim">%s</span>&nbsp;&nbsp;<a class="link" href="%s">%s</a></p>',
            $_->{date}, esc($_->{url}), esc($_->{meta}{title})
    } @articles;
    return $list || '<p class="dim">(no articles yet)</p>';
}

sub count { my ($n, $word) = @_; return "$n $word" . ($n == 1 ? '' : 's') }

# Articles: every .html file under src/articles/, including sub-folders.
sub read_articles {
    my @files;
    if (-d "$SRC/articles") {
        find({ no_chdir => 1, wanted => sub {
            my $name = basename($_);
            if (-d $_) {
                $File::Find::prune = 1 if $_ ne "$SRC/articles" && $name =~ /^[._]/;
            }
            elsif ($name =~ /\.html\z/ && $name !~ /^[._]/) {
                push @files, $_;
            }
        } }, "$SRC/articles");
    }

    my @articles;
    for my $file (sort @files) {
        my $src = File::Spec->abs2rel($file, $SRC);       # articles/spring-notes.html
        my ($meta, $body) = read_header(read_file($file), $src);
        next if is_yes($meta->{draft});
        die "$src: the header needs a  title:  line\n" unless length($meta->{title} // '');
        my ($date, $time) = check_date($meta->{date}, $src);
        (my $name = $src) =~ s/\.html\z//;
        push @articles, { src => $src, meta => $meta, body => $body, date => $date,
                          time => $time, url => "/$name/", out => "$OUT/$name/index.html" };
    }
    return @articles;
}

# Pages: the .html files directly in src/. index.html becomes the home page.
sub read_pages {
    opendir(my $dir, $SRC) or die "Can't open src/: $!\n";
    my @names = sort grep { /\.html\z/ && !/^[._]/ && -f "$SRC/$_" } readdir $dir;
    closedir $dir;

    my @pages;
    for my $file (@names) {
        my ($meta, $body) = read_header(read_file("$SRC/$file"), $file);
        next if is_yes($meta->{draft});
        die "$file: the limit: line needs a whole number, like  limit: 5\n"
            if defined $meta->{limit} && $meta->{limit} !~ /^[1-9]\d*\z/;
        (my $name = $file) =~ s/\.html\z//;
        my $home = $name eq 'index';
        push @pages, { src => $file, meta => $meta, body => $body,
                       url => $home ? '/' : "/$name/",
                       out => $home ? "$OUT/index.html" : "$OUT/$name/index.html" };
    }
    return @pages;
}

# Split a file into its header (the name: value lines between --- at the top) and its body.
sub read_header {
    my ($text, $where) = @_;
    return ({}, $text) unless $text =~ s/\A---[ \t]*\n(.*?)^---[ \t]*(?:\n|\z)//ms;
    return (read_settings($1, $where), $text);
}

# Read "name: value" lines. Headers and site.conf both use this format.
sub read_settings {
    my ($text, $where) = @_;
    my %settings;
    for my $line (split /\n/, $text) {
        next if $line =~ /^\s*(?:#|\z)/;
        my ($name, $value) = $line =~ /^\s*([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*\z/
            or die "$where: can't read the line \"$line\" (expected  name: value)\n";
        $value =~ s/^(["'])(.*)\1\z/$2/;    # "quoted values" work too
        $settings{lc $name} = $value;
    }
    return \%settings;
}

sub is_yes { return (shift // '') =~ /^(?:yes|true)\z/i }

# Check a YYYY-MM-DD date. Returns it, plus the same day as a number for the feed.
sub check_date {
    my ($date, $where) = @_;
    my ($y, $m, $d) = ($date // '') =~ /^(\d{4})-(\d\d)-(\d\d)/
        or die "$where: the header needs a date line like  date: 2026-11-17\n";
    my $time = eval { timegm(0, 0, 0, $d, $m - 1, $y) };
    die "$where: $y-$m-$d isn't a real date\n" unless defined $time;
    return ("$y-$m-$d", $time);
}

# ------------------------------------------------------------- templates

# The values a template can use: every header line, the site settings as
# site_title, site_url ... and also under their own names (a header line of
# the same name replaces those), title, url and build_year, and for articles
# date, year, month, day and number. All are HTML-escaped; content and
# articles are added separately because they're HTML already.
sub vars_for {
    my ($item) = @_;
    my %vars;
    for my $name (keys %SITE) {
        $vars{"site_$name"} = esc($SITE{$name});
        $vars{$name}        = esc($SITE{$name});      # the default, until a header line says otherwise
    }
    $vars{$_} = esc($item->{meta}{$_}) for keys %{ $item->{meta} };
    $vars{title} = esc($item->{meta}{title} // $SITE{title});
    $vars{url}   = esc($item->{url});
    $vars{build_year} = (gmtime)[5] + 1900;
    if (defined $item->{date}) {
        $vars{date} = $item->{date};
        @vars{qw(year month day)} = split /-/, $item->{date};
    }
    $vars{number} = $item->{number} if defined $item->{number};
    return %vars;
}

# Replace each {{ name }} in a template. What gets put in is never searched
# for more {{ }}, so an article can safely contain them.
sub fill {
    my ($template, $where, %vars) = @_;
    $template =~ s/\{\{\s*([\w-]+)\s*\}\}/value_for($1, $where, \%vars)/ge;
    return $template;
}

sub value_for {
    my ($name, $where, $vars) = @_;
    return $vars->{$name} if exists $vars->{$name};
    warn "note: {{ $name }} in $where had nothing to fill it, so it was left blank\n"
        unless $WARNED{"$where $name"}++;
    return '';
}

sub esc {
    my $text = shift // '';
    $text =~ s/&/&amp;/g;
    $text =~ s/</&lt;/g;
    $text =~ s/>/&gt;/g;
    $text =~ s/"/&quot;/g;
    return $text;
}

# ----------------------------------------------------------- search index

# Write /search-index.json: the title, category, date, address and plain
# text of every article and page except the home page.
sub write_search_index {
    my @lines = map {
        my %entry = (title    => $_->{meta}{title} // $SITE{title},
                     category => $_->{meta}{category} // '',
                     date     => $_->{date} // '',
                     url      => $_->{url},
                     content  => plain_text($_->{body}, !defined $_->{time}));
        '{' . join(',', map { json_string($_) . ':' . json_string($entry{$_}) }
                        qw(title category date url content)) . '}'
    } @_;
    write_file("$OUT/search-index.json", "[\n" . join(",\n", @lines) . "\n]\n");
}

# Turn HTML into searchable text: drop the tags and decode entities like &amp;.
sub plain_text {
    my ($html, $is_page) = @_;
    $html = $1 if $html =~ m{<article\b[^>]*>(.*)</article>}is;   # pages: just the writing
    $html =~ s/\{\{.*?\}\}/ /g if $is_page;                      # fill-ins like {{ articles }}
    $html =~ s{<(script|style)\b.*?</\1\s*>}{ }gis;
    $html =~ s/<!--.*?-->/ /gs;
    $html =~ s/<[^>]*>/ /g;
    $html =~ s/&(#\d+|#x[0-9A-Fa-f]+|[A-Za-z]+);/entity($1)/ge;
    $html =~ s/[\s\x{A0}]+/ /g;
    $html =~ s/\A | \z//g;
    return $html;
}

sub entity {
    my $name = shift;
    my $code = $name =~ /^#x(.+)/i ? hex $1 : $name =~ /^#(\d+)/ ? $1 : undef;
    return $ENTITY{$name} // "&$name;" unless defined $code;
    return $code > 0 && $code < 0x110000 ? chr $code : '';
}

sub json_string {
    my $text = shift // '';
    $text =~ s/(["\\])/\\$1/g;
    $text =~ s/\n/\\n/g;
    $text =~ s/\r/\\r/g;
    $text =~ s/\t/\\t/g;
    $text =~ s/([\x00-\x1F])/sprintf('\\u%04x', ord $1)/ge;
    return qq("$text");
}

# -------------------------------------------------------------- RSS feed

# Write /feed.xml with the newest articles, full text included.
sub write_feed {
    my @articles = @_;
    (my $base = $SITE{url} // '') =~ s{/+\z}{};
    warn "note: set  url:  in site.conf to your site's address so the feed's links work\n"
        if $base !~ m{^https?://} || $base =~ m{//(?:www\.)?example\.com\z};
    my $limit = $SITE{feed_items} =~ /^\d+\z/ ? $SITE{feed_items} : 20;
    my @items = grep { defined } @articles[0 .. $limit - 1];

    my $xml = qq(<?xml version="1.0" encoding="UTF-8"?>\n)
            . qq(<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n)
            . qq(<channel>\n)
            . qq(  <title>) . xml($SITE{title}) . qq(</title>\n)
            . qq(  <link>) . xml("$base/") . qq(</link>\n)
            . qq(  <description>) . xml($SITE{description} || $SITE{title}) . qq(</description>\n)
            . qq(  <atom:link href=") . xml("$base/feed.xml") . qq(" rel="self" type="application/rss+xml"/>\n);
    $xml .= qq(  <language>) . xml($SITE{language}) . qq(</language>\n) if length($SITE{language} // '');
    $xml .= qq(  <lastBuildDate>) . rss_date($items[0]{time}) . qq(</lastBuildDate>\n) if @items;

    for my $article (@items) {
        my $link = $base . $article->{url};
        my $html = $article->{body};
        $html =~ s{(\s(?:src|href|poster)\s*=\s*["'])/(?!/)}{$1$base/}gi;   # /media/... -> full address
        $html =~ s/[\x00-\x08\x0B\x0C\x0E-\x1F]//g;                         # characters XML can't hold
        $xml .= qq(  <item>\n)
              . qq(    <title>) . xml($article->{meta}{title}) . qq(</title>\n)
              . qq(    <link>) . xml($link) . qq(</link>\n)
              . qq(    <guid isPermaLink="true">) . xml($link) . qq(</guid>\n)
              . qq(    <pubDate>) . rss_date($article->{time}) . qq(</pubDate>\n)
              . qq(    <description>) . xml($html) . qq(</description>\n)
              . qq(  </item>\n);
    }
    $xml .= qq(</channel>\n</rss>\n);
    write_file("$OUT/feed.xml", $xml);
    return scalar @items;
}

sub xml { (my $text = esc(shift)) =~ s/'/&apos;/g; return $text }

sub rss_date {
    my @t = gmtime shift;
    return sprintf '%s, %02d %s %04d 00:00:00 +0000',
        $DAY[$t[6]], $t[3], $MONTH[$t[4]], $t[5] + 1900;
}

# ------------------------------------------------------------ other files

# Copy everything else in src/ unchanged, keeping each file's date so an
# upload tool like rsync can skip files that haven't changed.
sub copy_files {
    my $copied = 0;
    find({ no_chdir => 1, wanted => sub {
        return if $_ eq $SRC;
        my $rel  = File::Spec->abs2rel($_, $SRC);
        my $name = basename($_);
        if (-d $_) {
            $File::Find::prune = 1 if $name =~ /^[._]/ || $rel eq 'articles';
            return;
        }
        return if $name =~ /^[._]/;
        return if $rel eq $name && $name =~ /\.(?:html|njk)\z/;    # pages are built, not copied
        my $dest = "$OUT/$rel";
        make_path(dirname($dest));
        copy($_, $dest) or die "Can't copy src/$rel: $!\n";
        utime((stat $_)[8, 9], $dest);
        $copied++;
    } }, $SRC);
    return $copied;
}

sub read_file {
    my ($path) = @_;
    open(my $fh, '<:encoding(UTF-8)', $path) or die "Can't read $path: $!\n";
    my $text = do { local $/; <$fh> } // '';
    close $fh;
    $text =~ s/\A\x{FEFF}//;    # a byte-order mark some editors add
    $text =~ s/\r\n?/\n/g;      # Windows line endings
    return $text;
}

sub write_file {
    my ($path, $text) = @_;
    make_path(dirname($path));
    open(my $fh, '>:encoding(UTF-8)', $path) or die "Can't write $path: $!\n";
    print $fh $text;
    close $fh or die "Can't write $path: $!\n";
}

# --------------------------------------------------------------- preview

sub serve {
    my ($port) = @_;
    die "The port has to be a number, like: perl build.pl serve 8081\n" unless $port =~ /^\d+\z/;
    require IO::Socket::INET;
    try_build();
    my $server = IO::Socket::INET->new(LocalAddr => '127.0.0.1', LocalPort => $port,
                                       Proto => 'tcp', Listen => 16, ReuseAddr => 1)
        or die "Can't use port $port ($!). Try another: perl build.pl serve " . ($port + 1) . "\n";
    print "Preview: http://127.0.0.1:$port/   (Ctrl-C to stop)\n",
          "Saved changes are rebuilt automatically; reload the page to see them.\n";

    local $SIG{CHLD} = 'IGNORE';    # finished helper processes clean themselves up
    my $stamp = src_stamp();
    while (1) {
        my $client = $server->accept or next;
        my $now = src_stamp();
        if ($now ne $stamp) {
            $stamp = $now;
            print "Change saved, rebuilding...\n";
            try_build();
        }
        my $pid = fork;
        if (!defined $pid) { close $client; next }
        if ($pid == 0) { close $server; answer($client); exit 0 }    # helper process
        close $client;
    }
}

sub try_build { eval { build(); 1 } or print "Build failed: $@" }

# A fingerprint of src/ and site.conf that changes whenever a file is saved,
# added or removed.
sub src_stamp {
    my ($files, $latest) = (0, 0);
    find({ no_chdir => 1, wanted => sub {
        my $mtime = (stat $_)[9] // 0;
        $files++;
        $latest = $mtime if $mtime > $latest;
    } }, $SRC);
    return join '/', $files, $latest, (stat "$ROOT/site.conf")[9] // 0;
}

# Answer one browser request with a file from _site/.
sub answer {
    my ($client) = @_;
    binmode $client;
    local $SIG{ALRM} = sub { exit 0 };    # give up on connections that send nothing
    alarm 10;
    my $request = <$client>;
    my %header;
    while (defined(my $line = <$client>)) {
        last if $line =~ /^\r?\n\z/;
        $header{lc $1} = $2 if $line =~ /^([^:]+):\s*(.*?)\s*\z/;
    }
    alarm 0;
    return unless defined $request;

    my ($method, $target) = $request =~ m{^(\S+) +(\S+) +HTTP/}
        or return reply($client, 400, 'Bad Request');
    return reply($client, 405, 'Method Not Allowed') unless $method =~ /^(?:GET|HEAD)\z/;

    (my $raw = $target) =~ s/[?#].*//s;
    (my $path = $raw) =~ s/%([0-9A-Fa-f]{2})/chr hex $1/ge;

    # Only ever serve files from inside _site/
    return reply($client, 404, 'Not Found', $target)
        if $path !~ m{^/} || $path =~ /[\x00-\x1F]/ || grep { $_ eq '..' } split m{/}, $path;

    my $file = $OUT . $path;
    if (-d $file) {
        return redirect($client, "$raw/") unless $path =~ m{/\z};
        $file .= 'index.html';
    }
    return reply($client, 404, 'Not Found', $target) unless -f $file;
    send_file($client, $method, $file, $header{range});
}

sub send_file {
    my ($client, $method, $file, $range) = @_;
    my $size = -s $file;
    my ($from, $to, $status) = (0, $size - 1, '200 OK');

    # Browsers ask for parts of audio and video files so they can skip around.
    my ($first, $last) = ($range // '') =~ /^bytes=(\d*)-(\d*)\z/;
    if (defined $first && "$first$last" ne '') {
        if ($first eq '') { $from = $size - $last }    # "the last N bytes"
        else { $from = $first; $to = $last if $last ne '' && $last < $to }
        $from = 0 if $from < 0;
        if ($from >= $size || $from > $to) {
            print $client "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */$size\r\n",
                          "Content-Length: 0\r\nConnection: close\r\n\r\n";
            return;
        }
        $status = '206 Partial Content';
    }
    my $length = $size ? $to - $from + 1 : 0;

    print $client "HTTP/1.1 $status\r\n",
                  'Content-Type: ' . type_of($file) . "\r\n",
                  "Content-Length: $length\r\n",
                  ($status =~ /^206/ ? "Content-Range: bytes $from-$to/$size\r\n" : ''),
                  "Accept-Ranges: bytes\r\n",
                  "Cache-Control: no-store\r\n",
                  "Connection: close\r\n\r\n";
    return if $method eq 'HEAD';

    open(my $fh, '<:raw', $file) or return;
    seek $fh, $from, 0;
    my $left = $length;
    while ($left > 0) {
        my $got = read($fh, my $chunk, $left < 65536 ? $left : 65536) or last;
        print $client $chunk;
        $left -= $got;
    }
}

sub type_of {
    my ($ext) = $_[0] =~ /\.(\w+)\z/;
    return $TYPE{lc($ext // '')} // 'application/octet-stream';
}

sub reply {
    my ($client, $code, $reason, $target) = @_;
    print "  $code $reason: $target\n" if defined $target && $target ne '/favicon.ico';
    my $body = "$code $reason\n";
    print $client "HTTP/1.1 $code $reason\r\nContent-Type: text/plain; charset=utf-8\r\n",
                  'Content-Length: ' . length($body) . "\r\nConnection: close\r\n\r\n", $body;
}

sub redirect {
    my ($client, $location) = @_;
    print $client "HTTP/1.1 301 Moved Permanently\r\nLocation: $location\r\n",
                  "Content-Length: 0\r\nConnection: close\r\n\r\n";
}

# ------------------------------------------------------------------- run

my $command = shift(@ARGV) // 'build';
if    ($command eq 'build') { build() }
elsif ($command eq 'serve') { serve(shift(@ARGV) // 8080) }
else {
    die "Usage: perl build.pl               build the site into _site/\n",
        "       perl build.pl serve [port]  build it and preview it\n";
}
