# qutebrowser config
#
# Only settings that differ from the defaults belong here, so new defaults
# from upstream apply automatically. Reference: qute://help/settings.html

# pyright: reportUndefinedVariable=false
# pylint: disable=undefined-variable

config.load_autoconfig(False)

# Catppuccin Latte (Muted), see ~/.dotfiles/config/colors/catppuccin-latte.json
p = {
    'mauve': '#7c32a8',
    'red': '#b82530',
    'peach': '#a85820',
    'yellow': '#806010',
    'green': '#287028',
    'lavender': '#5858a0',
    'text': '#1e2028',
    'overlay0': '#747787',
    'surface0': '#adb0ba',
    'base': '#d4d6de',
    'mantle': '#cbcdd5',
    'crust': '#c1c4cc',
    'latte': '#eff1f5',
}

# General
c.history_gap_interval = -1
c.input.partial_timeout = 5000
c.messages.timeout = 2000
c.qt.highdpi = True
c.spellcheck.languages = ['en-US', 'sv-SE']
c.editor.command = ['kitty', 'nvim', '-c', 'set ft=text', '-c', 'call cursor({line}, {column})', '{file}']

# Content
c.content.javascript.clipboard = 'access-paste'
config.set('content.media.audio_capture', True, 'https://meet.google.com')
config.set('content.media.audio_video_capture', True, 'https://meet.google.com')
config.set('content.media.video_capture', True, 'https://meet.google.com')
config.set('content.notifications.enabled', False, 'https://www.netflix.com')
config.set('content.register_protocol_handler', False, 'https://mail.google.com?extsrc=mailto&url=%25s')
config.set('content.register_protocol_handler', False, 'https://calendar.google.com?cid=%25s')

# Google sign-in rejects the built-in ua-google quirk ("This browser or app may
# not be secure"). Firefox 135 works, see qutebrowser/qutebrowser#8492.
c.content.site_specific_quirks.skip = ['ua-google']
config.set('content.headers.user_agent', 'Mozilla/5.0 ({os_info}; rv:135.0) Gecko/20100101 Firefox/135', 'https://accounts.google.com/*')

# Completion
c.completion.cmd_history_max_items = -1
c.completion.timestamp_format = '%Y-%m-%d'

# Hints
c.hints.border = f'1px solid {p["text"]}'
c.hints.chars = 'asdfghjklqweruiopzxcvnm'
c.hints.uppercase = True

# Statusbar and tabs
c.statusbar.show = 'in-mode'
c.tabs.show = 'multiple'
c.tabs.mousewheel_switching = False
c.tabs.title.format = '{current_title}'
c.tabs.width = '20%'
c.tabs.padding = {'top': 2, 'bottom': 2, 'left': 5, 'right': 5}
c.tabs.indicator.width = 6
c.tabs.indicator.padding = {'top': 4, 'bottom': 4, 'left': 0, 'right': 4}

# URLs
c.url.default_page = '~/.dotfiles/config/qutebrowser/index.html'
c.url.start_pages = '~/.dotfiles/config/qutebrowser/index.html'
c.url.open_base_url = True

# Fonts
c.fonts.default_family = ['monospace']
c.fonts.default_size = '14px'
c.fonts.completion.category = 'default_size default_family'
c.fonts.prompts = 'default_size default_family'
c.fonts.web.size.default_fixed = 14

# Colors: completion
c.colors.completion.fg = p['text']
c.colors.completion.odd.bg = p['base']
c.colors.completion.even.bg = p['mantle']
c.colors.completion.category.fg = p['lavender']
c.colors.completion.category.bg = p['base']
c.colors.completion.category.border.top = p['base']
c.colors.completion.category.border.bottom = p['base']
c.colors.completion.item.selected.fg = p['base']
c.colors.completion.item.selected.bg = p['lavender']
c.colors.completion.item.selected.border.top = p['lavender']
c.colors.completion.item.selected.border.bottom = p['lavender']
c.colors.completion.item.selected.match.fg = p['base']
c.colors.completion.match.fg = p['peach']
c.colors.completion.scrollbar.fg = p['text']
c.colors.completion.scrollbar.bg = p['base']

# Colors: context menu and tooltips
c.colors.contextmenu.menu.fg = p['text']
c.colors.contextmenu.menu.bg = p['base']
c.colors.contextmenu.selected.fg = p['base']
c.colors.contextmenu.selected.bg = p['lavender']
c.colors.contextmenu.disabled.fg = p['overlay0']
c.colors.contextmenu.disabled.bg = p['base']
c.colors.tooltip.fg = p['text']
c.colors.tooltip.bg = p['mantle']

# Colors: downloads
c.colors.downloads.bar.bg = p['base']
c.colors.downloads.start.fg = p['base']
c.colors.downloads.start.bg = p['lavender']
c.colors.downloads.stop.fg = p['base']
c.colors.downloads.stop.bg = p['green']
c.colors.downloads.error.fg = p['base']
c.colors.downloads.error.bg = p['red']

# Colors: hints and keyhints
c.colors.hints.fg = '#ffffff'
c.colors.hints.bg = p['lavender']
c.colors.hints.match.fg = p['crust']
c.colors.keyhint.fg = p['text']
c.colors.keyhint.suffix.fg = p['lavender']
c.colors.keyhint.bg = p['base']

# Colors: messages
c.colors.messages.error.fg = p['base']
c.colors.messages.error.bg = p['red']
c.colors.messages.error.border = p['red']
c.colors.messages.warning.fg = p['base']
c.colors.messages.warning.bg = p['yellow']
c.colors.messages.warning.border = p['yellow']
c.colors.messages.info.fg = p['text']
c.colors.messages.info.bg = p['base']
c.colors.messages.info.border = p['base']

# Colors: prompts
c.colors.prompts.fg = p['text']
c.colors.prompts.bg = p['base']
c.colors.prompts.border = p['base']
c.colors.prompts.selected.fg = p['text']
c.colors.prompts.selected.bg = p['surface0']

# Colors: statusbar
c.colors.statusbar.normal.fg = p['text']
c.colors.statusbar.normal.bg = p['base']
c.colors.statusbar.insert.fg = p['green']
c.colors.statusbar.insert.bg = p['base']
c.colors.statusbar.passthrough.fg = p['yellow']
c.colors.statusbar.passthrough.bg = p['base']
c.colors.statusbar.private.fg = p['mauve']
c.colors.statusbar.private.bg = p['base']
c.colors.statusbar.command.fg = p['lavender']
c.colors.statusbar.command.bg = p['base']
c.colors.statusbar.command.private.fg = p['mauve']
c.colors.statusbar.command.private.bg = p['mantle']
c.colors.statusbar.caret.fg = p['lavender']
c.colors.statusbar.caret.bg = p['base']
c.colors.statusbar.caret.selection.fg = p['lavender']
c.colors.statusbar.caret.selection.bg = p['base']
c.colors.statusbar.progress.bg = p['lavender']
c.colors.statusbar.url.fg = p['text']
c.colors.statusbar.url.error.fg = p['red']
c.colors.statusbar.url.hover.fg = p['peach']
c.colors.statusbar.url.success.http.fg = p['green']
c.colors.statusbar.url.success.https.fg = p['green']
c.colors.statusbar.url.warn.fg = p['yellow']

# Colors: tabs
c.colors.tabs.bar.bg = p['base']
c.colors.tabs.indicator.start = p['lavender']
c.colors.tabs.indicator.stop = p['green']
c.colors.tabs.indicator.error = p['red']
c.colors.tabs.odd.fg = p['lavender']
c.colors.tabs.odd.bg = p['crust']
c.colors.tabs.even.fg = p['lavender']
c.colors.tabs.even.bg = p['crust']
c.colors.tabs.selected.odd.fg = p['text']
c.colors.tabs.selected.odd.bg = p['latte']
c.colors.tabs.selected.even.fg = p['text']
c.colors.tabs.selected.even.bg = p['latte']
c.colors.tabs.pinned.odd.fg = p['base']
c.colors.tabs.pinned.odd.bg = p['mantle']
c.colors.tabs.pinned.even.fg = p['base']
c.colors.tabs.pinned.even.bg = p['lavender']
c.colors.tabs.pinned.selected.odd.fg = p['text']
c.colors.tabs.pinned.selected.odd.bg = p['mantle']
c.colors.tabs.pinned.selected.even.fg = p['text']
c.colors.tabs.pinned.selected.even.bg = p['mantle']

# Colors: webpage
c.colors.webpage.bg = p['base']
c.colors.webpage.preferred_color_scheme = 'light'

# Bindings: normal mode
config.bind('<', 'tab-move -')
config.bind('>', 'tab-move +')
config.bind('J', 'tab-prev')
config.bind('K', 'tab-next')
config.bind('e', 'edit-text')
config.bind('<Ctrl+e>', 'edit-text')

config.bind('b', 'cmd-set-text -s :bookmark-load')
config.bind('B', 'cmd-set-text -s :bookmark-load -t')
config.bind('wb', 'cmd-set-text -s :bookmark-load -w')
config.bind('q', 'cmd-set-text -s :quickmark-load')
config.bind('Q', 'cmd-set-text -s :quickmark-load -t')
config.bind('wq', 'cmd-set-text -s :quickmark-load -w')
config.unbind('m')
config.bind('mb', 'bookmark-add -t')
config.bind('mq', 'quickmark-save')

config.bind('W', 'open -w')
config.bind('ww', 'open -w')

config.bind('zd', 'spawn -d ~/scripts/qutebrowser/download.sh "{url}"')
config.bind('zD', 'hint links spawn -d ~/scripts/qutebrowser/download.sh "{hint-url}"')
config.bind('zo', 'spawn -d ~/scripts/qutebrowser/open.sh "{url}"')
config.bind('zO', 'hint links spawn -d ~/scripts/qutebrowser/open.sh "{hint-url}"')

# Swedish keyboard: ö/ä sit where ;/' are on US layouts
config.bind('ö', 'cmd-set-text :')
config.bind('Ö', 'cmd-set-text :')
config.bind('ä', 'cmd-set-text -s :open')
config.bind('Ä', 'cmd-set-text -s :open -t')

# Bindings: command mode
config.bind('<Ctrl+j>', 'completion-item-focus --history next', mode='command')
config.bind('<Ctrl+k>', 'completion-item-focus --history prev', mode='command')

# Bindings: insert mode
config.bind('<Ctrl+e>', 'edit-text', mode='insert')
