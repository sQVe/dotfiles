-- ┏━╸┏━┓┏━┓┏┳┓┏━┓╺┳╸╺┳╸┏━╸┏━┓┏━┓
-- ┣╸ ┃ ┃┣┳┛┃┃┃┣━┫ ┃  ┃ ┣╸ ┣┳┛┗━┓
-- ╹  ┗━┛╹┗╸╹ ╹╹ ╹ ╹  ╹ ┗━╸╹┗╸┗━┛

local M = {}

M.by_ft = {
  css = { 'prettier' },
  gdscript = { 'gdformat' },
  go = { 'goimports', 'gofumpt' },
  graphql = { 'prettier' },
  html = { 'prettier' },
  javascript = { 'vp_fmt', 'oxfmt', 'prettier', stop_after_first = true },
  javascriptreact = { 'vp_fmt', 'oxfmt', 'prettier', stop_after_first = true },
  json = { 'vp_fmt', 'oxfmt', 'prettier', stop_after_first = true },
  jsonc = { 'vp_fmt', 'oxfmt', 'prettier', stop_after_first = true },
  lua = { 'stylua' },
  markdown = { 'prettier', 'injected' },
  nix = { 'nixfmt' },
  rust = { 'rustfmt' },
  sh = { 'shfmt' },
  sql = { 'pg_format' },
  toml = { 'vp_fmt', 'taplo', stop_after_first = true },
  typescript = { 'vp_fmt', 'oxfmt', 'prettier', stop_after_first = true },
  typescriptreact = { 'vp_fmt', 'oxfmt', 'prettier', stop_after_first = true },
  typst = { 'typstyle' },
  yaml = { 'prettier' },
  ['_'] = { 'trim_newlines', 'trim_whitespace' },
}

M.override_formatting_settings = function()
  local util = require('conform.util')

  local oxfmt = require('conform.formatters.oxfmt')
  local prettier = require('conform.formatters.prettier')
  local shfmt = require('conform.formatters.shfmt')
  local stylua = require('conform.formatters.stylua')

  oxfmt.require_cwd = true
  prettier.require_cwd = true
  stylua.require_cwd = true

  -- Vite Plus bundles Oxfmt without an oxfmt binary, so run it through vp.
  require('conform').formatters.vp_fmt = {
    command = util.from_node_modules('vp'),
    args = { 'fmt', '--stdin-filepath', '$FILENAME' },
    cwd = function(_, ctx)
      return vim.fs.root(ctx.dirname, function(_, path)
        return vim.uv.fs_stat(path .. '/node_modules/.bin/vp') ~= nil
      end)
    end,
    require_cwd = true,
  }

  shfmt.args = { '-filename', '$FILENAME', '-i', '2', '-bn', '-ci', '-sr' }
end

return M
