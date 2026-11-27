-- ╺┳╸╻┏┳┓┏━╸┏━┓
--  ┃ ┃┃┃┃┣╸ ┣┳┛
--  ╹ ╹╹ ╹┗━╸╹┗╸

local M = {}

M.debounce = function(ms, fn)
  local timer

  return function(...)
    local argv = { ... }

    if timer == nil then
      timer = vim.uv.new_timer()
    end

    timer:start(ms, 0, function()
      timer:close()
      timer = nil
      vim.schedule_wrap(fn)(unpack(argv))
    end)
  end
end

return M
