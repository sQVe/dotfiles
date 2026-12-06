-- ╻  ┏━┓┏━┓┏━╸┏━┓┏┓╻┏━╸╻┏━╸
-- ┃  ┗━┓┣━┛┃  ┃ ┃┃┗┫┣╸ ┃┃╺┓
-- ┗━╸┗━┛╹  ┗━╸┗━┛╹ ╹╹  ╹┗━┛
-- Setup Language Server Protocol servers.

local map = require('sQVe.utils.map')
local utils = require('sQVe.plugins.lspconfig.utils')

local M = {
  'neovim/nvim-lspconfig',
  dependencies = {
    'b0o/schemastore.nvim',
  },
  ft = {
    -- bashls
    'sh',

    -- ccls
    'c',
    'cpp',
    'cuda',
    'objc',
    'objcpp',
    'proto',

    -- cssls and css_variables
    'css',

    -- gopls
    'go',
    'gomod',
    'gowork',
    'gotmpl',

    -- html
    'html',

    -- jsonls
    'json',
    'jsonc',

    -- lua_ls
    'lua',

    -- marksman,
    'markdown',

    -- nil_ls
    'nix',

    -- rust_analyzer
    'rust',

    -- yamlls
    'yaml',

    -- gdscript
    'gd',
    'gdscript',
    'gdscript3',

    -- tsc
    'javascript',
    'javascriptreact',
    'typescript',
    'typescriptreact',

    -- other filetypes where copilot might be useful
    'dockerfile',
    'gitcommit',
    'gitignore',
    'graphql',
    'make',
    'sql',
    'toml',
    'vim',
    'xml',
  },
}

M.config = function()
  local on_attach = function(_, bufnr)
    utils.map_diagnostic_keys(bufnr)
    utils.map_lookup_keys(bufnr)

    map('i', '<C-l>', function()
      vim.lsp.inline_completion.get()
    end, { expr = true, buffer = bufnr })
  end

  local capabilities = require('blink.cmp').get_lsp_capabilities()

  vim.lsp.inline_completion.enable()
  vim.lsp.handlers['textDocument/publishDiagnostics'] = utils.diagnostic_handler
  vim.lsp.log.set_level('OFF')

  -- Delete LSP keybindings.
  local defaults = { 'grn', 'gra', 'grr', 'gri', 'grt', 'gO' }
  for _, key in ipairs(defaults) do
    vim.keymap.del('n', key)
  end
  vim.keymap.del('i', '<C-S>')

  vim.lsp.config('ast_grep', {
    on_attach = on_attach,
    capabilities = capabilities,
  })

  vim.lsp.config('bashls', {
    on_attach = on_attach,
    capabilities = capabilities,
  })

  vim.lsp.config('ccls', {
    on_attach = on_attach,
    capabilities = capabilities,
  })

  vim.lsp.config('copilot', {
    on_attach = function(client, bufnr)
      on_attach(client, bufnr)
      utils.setup_copilot_commands(client, bufnr)
    end,
  })

  vim.lsp.config('cssls', {
    on_attach = on_attach,
    capabilities = capabilities,
    settings = {
      css = {
        validate = true,
        lint = { unknownAtRules = 'ignore' },
      },
    },
  })

  vim.lsp.config('css_variables', {
    on_attach = on_attach,
    capabilities = capabilities,
    settings = {
      cssVariables = {
        blacklistFolders = {
          '**/.cache',
          '**/.git',
          '**/.next',
          '**/dist',
          '**/node_modules',
          '**/tmp',
        },
        lookupFiles = {
          '**/*.css',
          'node_modules/@mantine/core/styles.css',
          'packages/design-system/node_modules/@mantine/core/styles.css',
        },
      },
    },
  })

  vim.lsp.config('gdscript', {
    on_attach = on_attach,
    capabilities = capabilities,
  })

  vim.lsp.config('gopls', {
    on_attach = on_attach,
    capabilities = capabilities,
    settings = {
      gopls = {
        analyses = {
          fillstruct = true,
          nilness = true,
          unusedparams = true,
          unusedwrite = true,
          useany = true,
        },
        completeUnimported = true,
        directoryFilters = { '-.git', '-node_modules' },
        gofumpt = true,
        usePlaceholders = true,
      },
    },
  })

  vim.lsp.config('html', {
    on_attach = on_attach,
    capabilities = capabilities,
  })

  vim.lsp.config('jsonls', {
    on_attach = on_attach,
    capabilities = capabilities,
    settings = {
      json = {
        schemas = require('schemastore').json.schemas(),
        validate = { enable = true },
      },
    },
  })

  vim.lsp.config('lua_ls', {
    on_attach = on_attach,
    capabilities = capabilities,
    settings = {
      Lua = {
        telemetry = { enable = false },
        workspace = {
          checkThirdParty = false,
          library = {
            '${3rd}/busted/library',
          },
        },
        diagnostics = {
          globals = { 'vim' },
        },
      },
    },
  })

  vim.lsp.config('marksman', {
    on_attach = on_attach,
    capabilities = capabilities,
  })

  vim.lsp.config('nil_ls', {
    on_attach = on_attach,
    capabilities = capabilities,
  })

  vim.lsp.config('rust_analyzer', {
    on_attach = function(client, bufnr)
      on_attach(client, bufnr)
      vim.lsp.inlay_hint.enable(true, { bufnr = bufnr })
    end,
    capabilities = capabilities,
    settings = {
      ['rust-analyzer'] = {
        check = { command = 'clippy' },
        inlayHints = {
          closureCaptureHints = { enable = true },
          lifetimeElisionHints = { enable = 'skip_trivial' },
        },
      },
    },
  })

  -- Start the Effect-patched TypeScript when the workspace root installs
  -- @effect/tsgo, since stock tsc ignores the @effect/language-service plugin.
  local default_tsc_cmd = vim.lsp.config.tsc.cmd

  vim.lsp.config('tsc', {
    on_attach = on_attach,
    capabilities = capabilities,
    cmd = function(dispatchers, config)
      local effect_tsgo = vim.fs.joinpath(config.root_dir, 'node_modules/.bin/effect-tsgo')

      if vim.fn.executable(effect_tsgo) ~= 1 then
        return default_tsc_cmd(dispatchers, config)
      end

      return vim.lsp.rpc.start({ effect_tsgo, 'tsc', '--lsp', '--stdio' }, dispatchers)
    end,
  })

  vim.lsp.config('yamlls', {
    on_attach = on_attach,
    capabilities = capabilities,
    settings = {
      yaml = {
        schemaStore = { enable = false, url = '' },
        schemas = require('schemastore').yaml.schemas(),
      },
    },
  })

  vim.lsp.enable({
    'ast_grep',
    'bashls',
    'ccls',
    'copilot',
    'css_variables',
    'cssls',
    'gdscript',
    'gopls',
    'html',
    'jsonls',
    'lua_ls',
    'marksman',
    'nil_ls',
    'rust_analyzer',
    'tsc',
    'yamlls',
  })

  -- Configure diagnostics.
  vim.diagnostic.config({
    signs = {
      text = {
        [vim.diagnostic.severity.ERROR] = '󰁕',
        [vim.diagnostic.severity.WARN] = '󰁕',
        [vim.diagnostic.severity.INFO] = '󰁕',
        [vim.diagnostic.severity.HINT] = '󰁕',
      },
    },
    severity_sort = true,
    underline = { severity = { min = vim.diagnostic.severity.WARN } },
    virtual_text = false,
  })
end

return M
