-- A plugin-free config for SSH hosts. It reuses the full config's options and
-- leaves out plugins, LSPs and formatters, which a host does not have.

local full_config =
  vim.fs.joinpath(vim.fs.dirname(vim.fn.resolve(vim.env.MYVIMRC)), '..', 'nvim')
vim.opt.runtimepath:prepend(vim.fs.normalize(full_config))

require('sQVe.config.options')

-- An SSH session has no Wayland clipboard; OSC 52 copies to the laptop's terminal.
vim.g.clipboard = 'osc52'

-- Branches on this host may come from other people's pull requests.
vim.o.exrc = false

vim.o.foldmethod = 'indent'
vim.cmd.colorscheme('default')

vim.keymap.set('n', '<Leader>w', '<Cmd>write<CR>', { desc = 'Write buffer' })
vim.keymap.set(
  'n',
  '<Esc>',
  '<Cmd>nohlsearch<CR><Esc>',
  { desc = 'Clear search highlight' }
)
